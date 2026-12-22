import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { artifactDir, artifactPath } from "./add-artifact.js";
import { toKebabCase } from "./add-artifact-type.js";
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
  /**
   * Full path relative to specsRoot for each (slug, version) pair.
   * Key: `${slug}\0${version}`, value: e.g. `artifacts/entity/entity-a.v1.md`.
   */
  paths: Map<string, string>;
}

export function latestVersion(scan: ArtifactScan, slug: string): number | undefined {
  return scan.versions.get(slug)?.at(-1);
}

export async function scanArtifacts(specsRoot: string): Promise<ArtifactScan> {
  const artifactsDir = join(specsRoot, "artifacts");
  const versions = new Map<string, number[]>();
  const paths = new Map<string, string>();

  const walkDir = async (dir: string, prefix: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        await walkDir(join(dir, entry.name), `${prefix}${entry.name}/`);
      } else {
        const m = ARTIFACT_FILE_NAME.exec(entry.name);
        if (!m) continue;
        const slug = m[1] as string;
        const version = Number(m[2]);
        (versions.get(slug) ?? versions.set(slug, []).get(slug)!).push(version);
        paths.set(`${slug}\0${version}`, `artifacts/${prefix}${entry.name}`);
      }
    }
  };
  await walkDir(artifactsDir, "");

  for (const list of versions.values()) list.sort((a, b) => a - b);
  return { versions, paths };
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
  /** New type subdirectories that must be created before writing (relative to specs root). */
  newDirs?: string[];
}

export function emptyPlan(): FilePlan {
  return { renamedFiles: [], created: [], rewritten: [], deleted: [], updatedFiles: [] };
}

const STORY_STEP_PATH = /^stories\/(?:.+\/)?steps\/\d{3}\.md$/;

/** True for main-path and (nested) branch step files under `stories/`. */
export function isStoryStepPath(path: string): boolean {
  return STORY_STEP_PATH.test(path);
}

/**
 * Plans moving artifacts to new slugs:
 * - all versions of a moved artifact are renamed into the new type subfolder and get the new name/type
 *   in their frontmatter;
 * - links to the old slugs are rewritten, all mappings in one pass, in every markdown file under the specs root
 *   except older versions of other artifacts (history). Link text is updated only if it equals the old name.
 * - story and branch step files whose `artifactSlug` frontmatter matches a moved artifact are updated as well.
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
  const newTypeDirs = new Set<string>();
  for (const m of moves) {
    const newTypeKebab = toKebabCase(m.newType);
    for (const version of scan.versions.get(m.oldSlug) ?? []) {
      const from = scan.paths.get(`${m.oldSlug}\0${version}`)!;
      ownPaths.add(from);
      const original = await readFile(join(specsRoot, from), "utf8");
      const { data } = splitFrontmatter(original);
      const updates: Record<string, string> = {};
      if (data.name !== m.newName) updates.name = m.newName;
      if (data.type !== m.newType) updates.type = m.newType;
      const content = rewrite(Object.keys(updates).length > 0 ? updateFrontmatter(original, updates, version) : original);
      const to = artifactPath(newTypeKebab, m.newSlug, version);
      if (from !== to) {
        newTypeDirs.add(artifactDir(newTypeKebab));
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
  // Record any new type subdirectories so executePlan can mkdir them before writing.
  (plan as FilePlan & { newDirs?: string[] }).newDirs = [...newTypeDirs];

  // all other files that may contain links
  const candidates = (await listSpecs(specsRoot))
    .map((s) => s.path)
    .filter((path) => {
      if (ownPaths.has(path)) return false;
      // For artifact files at any depth under artifacts/, extract just the filename to match.
      if (path.startsWith("artifacts/")) {
        const fileName = path.slice(path.lastIndexOf("/") + 1);
        const m = ARTIFACT_FILE_NAME.exec(fileName);
        // older versions of other artifacts are history: leave them alone
        if (m && Number(m[2]) !== latestVersion(scan, m[1] as string)) return false;
      }
      return true;
    });
  await mapBatched(candidates, async (path) => {
    const original = await readFile(join(specsRoot, path), "utf8");
    let content = rewrite(original);
    if (isStoryStepPath(path)) {
      const { data } = splitFrontmatter(original);
      const slug = data.artifactSlug;
      if (typeof slug === "string") {
        const move = bySlug.get(slug);
        if (move && move.newSlug !== slug) {
          content = updateFrontmatter(content, { artifactSlug: move.newSlug }, 1);
        }
      }
    }
    if (content !== original) {
      plan.rewritten.push({ path, content });
      plan.updatedFiles.push(path);
    }
  });
  return plan;
}

/**
 * Applies a plan: creates new type dirs, creates new files (rolled back if one fails), rewrites files
 * atomically, deletes old files last. Not a transaction; git is the recovery path for a crash in the middle.
 */
export async function executePlan(specsRoot: string, plan: FilePlan): Promise<void> {
  // Ensure new type subdirectories exist before writing.
  if (plan.newDirs && plan.newDirs.length > 0) {
    await Promise.all(plan.newDirs.map((d) => mkdir(join(specsRoot, d), { recursive: true })));
  }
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
