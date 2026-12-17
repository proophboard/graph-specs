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
}

/**
 * Command: Change Artifact Markdown.
 * Replaces the body of the latest version of an artifact; the frontmatter is kept as it is. Nothing else is
 * updated: relationships come from the links in the new content and are picked up by the next query, because
 * the ArtifactIndex re-reads files that changed.
 */
export function changeArtifactMarkdown(
  specsRoot: string,
  input: ChangeArtifactMarkdownInput,
): Promise<ArtifactMeta & { file: string }> {
  return exclusive(async () => {
    const { slug, content } = input;
    if (typeof slug !== "string" || slug === "") throw new CommandError("validation", "slug is required");
    if (typeof content !== "string") throw new CommandError("validation", "content must be a string");

    let files: string[] = [];
    try {
      files = await readdir(join(specsRoot, "artifacts"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    let version = 0;
    for (const file of files) {
      const m = ARTIFACT_FILE_NAME.exec(file);
      if (m && m[1] === slug) version = Math.max(version, Number(m[2]));
    }
    if (version === 0) throw new CommandError("not-found", `No artifact with slug "${slug}"`);

    const file = artifactFileName(slug, version);
    const path = join(specsRoot, "artifacts", file);
    const original = await readFile(path, "utf8");
    const block = frontmatterBlock(original);
    const { data } = splitFrontmatter(original);
    // Keep the original frontmatter text untouched; only the body is replaced.
    const tmp = `${path}.tmp`;
    await writeFile(tmp, block + renderBody(content));
    await rename(tmp, path);
    return {
      name: typeof data.name === "string" ? data.name : slug,
      slug,
      type: typeof data.type === "string" ? data.type : "",
      version,
      file,
    };
  });
}
