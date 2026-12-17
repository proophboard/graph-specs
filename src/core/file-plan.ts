import { readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { artifactFileName } from "./add-artifact.js";
import { ARTIFACT_FILE_NAME } from "./artifact-index.js";
import { CommandError } from "./errors.js";
import { escapeLinkText, rewriteArtifactLinks, splitFrontmatter, updateFrontmatter } from "./markdown.js";
import { listSpecs } from "./specs.js";

/**
 * Shared engine for commands that change artifact slugs (Rename Artifact, Change Artifact Type,
 * Rename Artifact Type): plan all file changes in memory first, then apply them.
 */

const BATCH = 64;

export async function mapBatched<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += BATCH) out.push(...(await Promise.all(items.slice(i, i + BATCH).map(fn))));
  return out;
}

/** Writes through a temp file + rename, so a reader never sees a half-written file. */
export async function writeAtomic(path: string, content: string): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, content);
  await rename(tmp, path);
}

export interface ArtifactScan {
  /** Version numbers per slug, ascending. */
  versions: Map<string, number[]>;
}

export function latestVersion(scan: ArtifactScan, slug: string): number | undefined {
  return scan.versions.get(slug)?.at(-1);
}

export async function scanArtifacts(specsRoot: string): Promise<ArtifactScan> {
  let files: string[] = [];
  try {
    files = await readdir(join(specsRoot, "artifacts"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const versions = new Map<string, number[]>();
  for (const file of files) {
    const m = ARTIFACT_FILE_NAME.exec(file);
    if (!m) continue;
    (versions.get(m[1] as string) ?? versions.set(m[1] as string, []).get(m[1] as string)!).push(Number(m[2]));
  }
  for (const list of versions.values()) list.sort((a, b) => a - b);
  return { versions };
}

export interface Move {
  oldSlug: string;
  newSlug: string;
  oldName: string;
  newName: string;
  newType: string;
}

/** All file changes of a command. Paths are relative to the specs root. */
export interface FilePlan {
  renamedFiles: { from: string; to: string }[];
  /** New files, created exclusively (never overwrite). */
  created: { path: string; content: string }[];
  /** Existing files that are rewritten in place. */
  rewritten: { path: string; content: string }[];
  /** Old files, deleted after everything else succeeded. */
  deleted: string[];
  /** Files whose content changed, by their path after the command. */
  updatedFiles: string[];
}

export function emptyPlan(): FilePlan {
  return { renamedFiles: [], created: [], rewritten: [], deleted: [], updatedFiles: [] };
}

const artifactPath = (slug: string, version: number) => `artifacts/${artifactFileName(slug, version)}`;

/**
 * Plans moving artifacts to new slugs:
 * - all versions of a moved artifact are renamed and get the new name/type in their frontmatter;
 * - links to the old slugs are rewritten, all mappings in one pass, in every markdown file under the specs root
 *   except older versions of other artifacts (history). Link text is updated only if it equals the old name.
 * Throws `conflict` if a new slug is taken or two moves end up with the same slug.
 */
export async function planMoves(specsRoot: string, moves: Move[], scan: ArtifactScan): Promise<FilePlan> {
  const plan = emptyPlan();
  const bySlug = new Map(moves.map((m) => [m.oldSlug, m]));

  const newSlugs = new Set<string>();
  for (const m of moves) {
    if (m.newSlug === m.oldSlug) continue;
    if (scan.versions.has(m.newSlug) || newSlugs.has(m.newSlug)) {
      throw new CommandError("conflict", `An artifact with slug "${m.newSlug}" already exists`);
    }
    newSlugs.add(m.newSlug);
  }

  const rewrite = (text: string) =>
    rewriteArtifactLinks(text, (link) => {
      const m = bySlug.get(link.slug);
      if (!m) return null;
      const renamedText =
        m.newName !== m.oldName && (link.text === m.oldName || link.text === escapeLinkText(m.oldName));
      return { slug: m.newSlug, text: renamedText ? escapeLinkText(m.newName) : link.text };
    }).markdown;

  // files of the moved artifacts
  const ownPaths = new Set<string>();
  for (const m of moves) {
    for (const version of scan.versions.get(m.oldSlug) ?? []) {
      const from = artifactPath(m.oldSlug, version);
      ownPaths.add(from);
      const original = await readFile(join(specsRoot, from), "utf8");
      const { data } = splitFrontmatter(original);
      const updates: Record<string, string> = {};
      if (data.name !== m.newName) updates.name = m.newName;
      if (data.type !== m.newType) updates.type = m.newType;
      const content = rewrite(Object.keys(updates).length > 0 ? updateFrontmatter(original, updates, version) : original);
      const to = artifactPath(m.newSlug, version);
      if (from !== to) {
        plan.renamedFiles.push({ from, to });
        plan.created.push({ path: to, content });
        plan.deleted.push(from);
        plan.updatedFiles.push(to);
      } else if (content !== original) {
        plan.rewritten.push({ path: from, content });
        plan.updatedFiles.push(from);
      }
    }
  }

  // all other files that may contain links
  const candidates = (await listSpecs(specsRoot))
    .map((s) => s.path)
    .filter((path) => {
      if (ownPaths.has(path)) return false;
      const m = ARTIFACT_FILE_NAME.exec(path.startsWith("artifacts/") ? path.slice("artifacts/".length) : "");
      // older versions of other artifacts are history: leave them alone
      return !(m && Number(m[2]) !== latestVersion(scan, m[1] as string));
    });
  await mapBatched(candidates, async (path) => {
    const original = await readFile(join(specsRoot, path), "utf8");
    const content = rewrite(original);
    if (content !== original) {
      plan.rewritten.push({ path, content });
      plan.updatedFiles.push(path);
    }
  });
  return plan;
}

/**
 * Applies a plan: creates new files (rolled back if one fails), rewrites files atomically, deletes old files last.
 * Not a transaction; git is the recovery path for a crash in the middle.
 */
export async function executePlan(specsRoot: string, plan: FilePlan): Promise<void> {
  const createdPaths: string[] = [];
  let current = "";
  try {
    for (const file of plan.created) {
      current = file.path;
      await writeFile(join(specsRoot, file.path), file.content, { flag: "wx" });
      createdPaths.push(file.path);
    }
  } catch (err) {
    await Promise.all(createdPaths.map((p) => unlink(join(specsRoot, p)).catch(() => undefined)));
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      throw new CommandError("conflict", `${current} already exists`);
    }
    throw err;
  }
  await mapBatched(plan.rewritten, (file) => writeAtomic(join(specsRoot, file.path), file.content));
  await Promise.all(plan.deleted.map((path) => unlink(join(specsRoot, path))));
}
