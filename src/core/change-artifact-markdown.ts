import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactMeta } from "../shared/types.js";
import { artifactFileName, renderBody } from "./add-artifact.js";
import { toKebabCase } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";
import { exclusive } from "./lock.js";
import { frontmatterBlock, splitFrontmatter } from "./markdown.js";
import { scanArtifacts, latestVersion } from "./file-plan.js";
import { readTemplate } from "./get-artifact-type-template.js";
import { validateAgainstTemplate } from "./template-binding.js";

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
 * (from pb.gdd.json). When `currentVersion` is set:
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

    const scan = await scanArtifacts(specsRoot);
    const latest = latestVersion(scan, slug);
    if (latest === undefined) throw new CommandError("not-found", `No artifact with slug "${slug}"`);

    // Determine which file to write.
    const targetVersion = currentVersion ? Number(currentVersion.slice(1)) : latest;
    // Use the scanned path for the target version if it exists; construct it for a new version file.
    const targetKey = `${slug}\0${targetVersion}`;
    const latestPath = scan.paths.get(`${slug}\0${latest}`)!;
    const existingTargetPath = scan.paths.get(targetKey);

    // The file path: use the existing scanned path if the target version already exists;
    // otherwise derive the path by keeping the same type subfolder as the latest version.
    const file = existingTargetPath
      ? existingTargetPath
      : (() => {
          // New version file: same subfolder as the latest version.
          const latestDir = latestPath.slice(0, latestPath.lastIndexOf("/") + 1); // e.g. "artifacts/entity/"
          return `${latestDir}${artifactFileName(slug, currentVersion!)}`;
        })();
    const path = join(specsRoot, file);

    // Read frontmatter from the target file if it exists, otherwise from the latest version file.
    const sourcePath =
      currentVersion && targetVersion !== latest
        ? join(specsRoot, latestPath)
        : path;

    const original = await readFile(sourcePath, "utf8");
    const block = frontmatterBlock(original);
    const { data } = splitFrontmatter(original);

    // If we're writing to a different version file, update the version field in the frontmatter.
    const updatedBlock =
      currentVersion && targetVersion !== latest
        ? block.replace(/^version: \d+$/m, `version: ${targetVersion}`)
        : block;

    // Validate content against the artifact type's template, if one is configured.
    if (typeof data.type === "string" && data.type !== "") {
      const templateContent = await readTemplate(specsRoot, toKebabCase(data.type));
      if (templateContent !== null) {
        const result = validateAgainstTemplate(templateContent, content);
        if (!result.ok) {
          throw new CommandError(
            "validation",
            `Content does not match the template for type "${data.type}":\n` +
              result.errors.map((e) => `  - ${e}`).join("\n"),
          );
        }
      }
    }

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
