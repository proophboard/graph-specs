import { readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactMeta } from "../shared/types.js";
import { artifactFileName, renderBody } from "./add-artifact.js";
import { ARTIFACT_FILE_NAME } from "./artifact-index.js";
import { CommandError } from "./errors.js";
import { exclusive } from "./lock.js";
import { frontmatterBlock, splitFrontmatter } from "./markdown.js";

export interface ChangeArtifactMarkdownInput {
  /** Slug of the artifact. */
  slug?: unknown;
  /** New markdown body (everything after the frontmatter). */
  content?: unknown;
  /**
   * Version label to write the updated artifact to, e.g. "v2". When omitted, the latest
   * existing version file is overwritten in place. When set (from currentVersion in config),
   * the write targets `<slug>.<currentVersion>.md`; if that file already exists it is
   * overwritten, otherwise a new versioned file is created, leaving older version files intact.
   */
  currentVersion?: string;
}

/**
 * Command: Change Artifact Markdown.
 * Replaces the body of an artifact, targeting the file version indicated by `currentVersion`
 * (from pb.graph-specs.json). When `currentVersion` is set:
 * - if `<slug>.<currentVersion>.md` already exists, it is overwritten in place;
 * - otherwise a new file is created at that version, copying frontmatter from the latest
 *   existing version file and leaving older files intact.
 * When `currentVersion` is not set, the latest existing version file is overwritten (original behaviour).
 * Nothing else is updated: relationships come from links in the new content and are picked up by
 * the next query, because the ArtifactIndex re-reads files that changed.
 */
export function changeArtifactMarkdown(
  specsRoot: string,
  input: ChangeArtifactMarkdownInput,
): Promise<ArtifactMeta & { file: string }> {
  return exclusive(async () => {
    const { slug, content, currentVersion } = input;
    if (typeof slug !== "string" || slug === "") throw new CommandError("validation", "slug is required");
    if (typeof content !== "string") throw new CommandError("validation", "content must be a string");

    let files: string[] = [];
    try {
      files = await readdir(join(specsRoot, "artifacts"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    let latestVersion = 0;
    for (const file of files) {
      const m = ARTIFACT_FILE_NAME.exec(file);
      if (m && m[1] === slug) latestVersion = Math.max(latestVersion, Number(m[2]));
    }
    if (latestVersion === 0) throw new CommandError("not-found", `No artifact with slug "${slug}"`);

    // Determine which file to write.
    // When currentVersion is set, extract its numeric part and check if that file already exists.
    const targetVersion = currentVersion ? Number(currentVersion.slice(1)) : latestVersion;
    const file = artifactFileName(slug, currentVersion ?? latestVersion);
    const path = join(specsRoot, "artifacts", file);

    // Read frontmatter from the target file if it exists, otherwise from the latest version file.
    const sourcePath =
      currentVersion && targetVersion !== latestVersion
        ? join(specsRoot, "artifacts", artifactFileName(slug, latestVersion))
        : path;

    const original = await readFile(sourcePath, "utf8");
    const block = frontmatterBlock(original);
    const { data } = splitFrontmatter(original);

    // If we're writing to a different version file, update the version field in the frontmatter.
    const updatedBlock =
      currentVersion && targetVersion !== latestVersion
        ? block.replace(/^version: \d+$/m, `version: ${targetVersion}`)
        : block;

    const tmp = `${path}.tmp`;
    await writeFile(tmp, updatedBlock + renderBody(content));
    await rename(tmp, path);
    return {
      name: typeof data.name === "string" ? data.name : slug,
      slug,
      type: typeof data.type === "string" ? data.type : "",
      version: targetVersion,
      file,
    };
  });
}
