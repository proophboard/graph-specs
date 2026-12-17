import { readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { MoveArtifactResult } from "../shared/types.js";
import { artifactFileName, artifactSlug, findType, slugExists } from "./add-artifact.js";
import { ARTIFACT_FILE_NAME } from "./artifact-index.js";
import { CommandError } from "./errors.js";
import { parseBoolean } from "./list-artifacts.js";
import { exclusive } from "./lock.js";
import { escapeLinkText, rewriteArtifactLinks, splitFrontmatter, updateFrontmatter } from "./markdown.js";
import { listSpecs } from "./specs.js";

interface MoveRequest {
  slug: unknown;
  newName?: string;
  newType?: string;
  dryRun: unknown;
}

const BATCH = 64;

async function mapBatched<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += BATCH) out.push(...(await Promise.all(items.slice(i, i + BATCH).map(fn))));
  return out;
}

/** Writes through a temp file + rename, so a reader never sees a half-written file. */
async function writeAtomic(path: string, content: string): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, content);
  await rename(tmp, path);
}

/**
 * Moves an artifact to a new slug (new name and/or new type) and rewrites every link to it.
 *
 * - All versions of the artifact are renamed and get the new `name`/`type` in their frontmatter.
 * - Links `/artifacts/<old>` are rewritten in all markdown files under the specs root, except in older versions
 *   of *other* artifacts (history). Link text is updated only if it equals the old name.
 * - Everything is computed in memory first. Then: new files are created (rolled back on failure), other files
 *   are rewritten atomically, and the old files are deleted last. This is not a transaction; git is the
 *   recovery path for a crash in the middle.
 */
export function moveArtifact(specsRoot: string, request: MoveRequest): Promise<MoveArtifactResult> {
  return exclusive(() => doMove(specsRoot, request));
}

async function doMove(specsRoot: string, request: MoveRequest): Promise<MoveArtifactResult> {
  const { slug: oldSlug } = request;
  if (typeof oldSlug !== "string" || oldSlug === "") throw new CommandError("validation", "slug is required");
  const dryRun = parseBoolean(request.dryRun, "dryRun");
  const artifactsDir = join(specsRoot, "artifacts");

  // 1. all files of the artifact, and the latest version of every artifact
  let files: string[];
  try {
    files = await readdir(artifactsDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    files = [];
  }
  const latest = new Map<string, number>();
  const ownVersions: number[] = [];
  for (const file of files) {
    const m = ARTIFACT_FILE_NAME.exec(file);
    if (!m) continue;
    const version = Number(m[2]);
    if (version > (latest.get(m[1] as string) ?? 0)) latest.set(m[1] as string, version);
    if (m[1] === oldSlug) ownVersions.push(version);
  }
  if (ownVersions.length === 0) throw new CommandError("not-found", `No artifact with slug "${oldSlug}"`);
  ownVersions.sort((a, b) => a - b);

  // 2. current and new identity
  const current = splitFrontmatter(
    await readFile(join(artifactsDir, artifactFileName(oldSlug, latest.get(oldSlug)!)), "utf8"),
  ).data;
  const oldName = typeof current.name === "string" ? current.name : oldSlug;
  const oldType = typeof current.type === "string" ? current.type : "";
  if (oldType === "") throw new CommandError("validation", `Artifact "${oldSlug}" has no type in its frontmatter`);

  const newName = (request.newName ?? oldName).trim();
  let newType = oldType;
  if (request.newType !== undefined) {
    const type = await findType(specsRoot, request.newType);
    if (!type) throw new CommandError("validation", `Artifact type "${request.newType}" does not exist`);
    newType = type.name;
  }
  if (newName === oldName && newType === oldType) {
    throw new CommandError("validation", "Nothing to change: the name and type are the same as before");
  }
  const newSlug = artifactSlug(newType, newName);
  if (newSlug !== oldSlug && (await slugExists(artifactsDir, newSlug))) {
    throw new CommandError("conflict", `An artifact with slug "${newSlug}" already exists`);
  }

  // 3. compute all new contents in memory
  const rewrite = (text: string) =>
    rewriteArtifactLinks(text, (link) =>
      link.slug !== oldSlug
        ? null
        : {
            slug: newSlug,
            text: link.text === oldName || link.text === escapeLinkText(oldName) ? escapeLinkText(newName) : link.text,
          },
    ).markdown;

  const ownPaths = new Set(ownVersions.map((v) => `artifacts/${artifactFileName(oldSlug, v)}`));
  const renamedFiles: { from: string; to: string }[] = [];
  const created: { path: string; content: string }[] = []; // own files under their new names
  const rewritten: { path: string; content: string }[] = []; // other files, in place
  const updatedFiles: string[] = [];

  for (const version of ownVersions) {
    const from = `artifacts/${artifactFileName(oldSlug, version)}`;
    const to = `artifacts/${artifactFileName(newSlug, version)}`;
    const original = await readFile(join(specsRoot, from), "utf8");
    const content = rewrite(updateFrontmatter(original, { name: newName, type: newType }, version));
    if (from !== to) {
      renamedFiles.push({ from, to });
      created.push({ path: to, content });
      updatedFiles.push(to);
    } else if (content !== original) {
      rewritten.push({ path: from, content });
      updatedFiles.push(from);
    }
  }

  const candidates = (await listSpecs(specsRoot))
    .map((s) => s.path)
    .filter((path) => {
      if (ownPaths.has(path)) return false;
      const m = ARTIFACT_FILE_NAME.exec(path.startsWith("artifacts/") ? path.slice("artifacts/".length) : "");
      // older versions of other artifacts are history: leave them alone
      return !(m && Number(m[2]) !== latest.get(m[1] as string));
    });
  await mapBatched(candidates, async (path) => {
    const original = await readFile(join(specsRoot, path), "utf8");
    const content = rewrite(original);
    if (content !== original) {
      rewritten.push({ path, content });
      updatedFiles.push(path);
    }
  });
  updatedFiles.sort();

  const result: MoveArtifactResult = {
    oldSlug,
    newSlug,
    name: newName,
    type: newType,
    renamedFiles,
    updatedFiles,
    dryRun,
  };
  if (dryRun) return result;

  // 4. write: create new files (roll back on failure), rewrite others, delete old files last
  const createdPaths: string[] = [];
  try {
    for (const file of created) {
      await writeFile(join(specsRoot, file.path), file.content, { flag: "wx" });
      createdPaths.push(file.path);
    }
  } catch (err) {
    await Promise.all(createdPaths.map((p) => unlink(join(specsRoot, p)).catch(() => undefined)));
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      throw new CommandError("conflict", `An artifact with slug "${newSlug}" already exists`);
    }
    throw err;
  }
  await mapBatched(rewritten, (file) => writeAtomic(join(specsRoot, file.path), file.content));
  await Promise.all(renamedFiles.map((r) => unlink(join(specsRoot, r.from))));
  return result;
}
