import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { DeleteArtifactResult } from "../shared/types.js";
import { ARTIFACT_FILE_NAME, ArtifactIndex } from "./artifact-index.js";
import { CommandError } from "./errors.js";
import { isStoryStepPath } from "./file-plan.js";
import { parseBoolean } from "./list-artifacts.js";
import { exclusive } from "./lock.js";
import { extractArtifactLinks, splitFrontmatter } from "./markdown.js";
import { listSpecs } from "./specs.js";

export interface DeleteArtifactInput {
  /** Slug of the artifact. */
  slug?: unknown;
  /** Only check and report, delete nothing. */
  dryRun?: unknown;
}

const FIELDS = new Set(["slug", "dryRun"]);
const BATCH = 64;

/**
 * Command: Delete Artifact.
 * Deletes all versions of an artifact, but only if it has no relationship to another existing artifact, in either
 * direction (links it contains to other artifacts, and links in other artifacts' latest versions to it). Otherwise
 * it fails with `conflict` and deletes nothing: remove the links first (Change Artifact Markdown).
 *
 * Links to artifacts that do not exist (dangling) are not relationships and do not block.
 * Links from files outside the relationship graph (stories, older versions of other artifacts) do not block either;
 * they are reported as `looseReferences`, since they will point nowhere afterwards.
 *
 * With `dryRun: true` nothing is deleted and the result tells whether the artifact is deletable.
 */
export function deleteArtifact(specsRoot: string, input: DeleteArtifactInput): Promise<DeleteArtifactResult> {
  return exclusive(async () => {
    const unknown = Object.keys(input).filter((k) => !FIELDS.has(k));
    if (unknown.length > 0) {
      throw new CommandError("validation", `Unsupported field(s): ${unknown.join(", ")} (accepts slug, dryRun)`);
    }
    const { slug } = input;
    if (typeof slug !== "string" || slug === "") throw new CommandError("validation", "slug is required");
    const dryRun = parseBoolean(input.dryRun, "dryRun");

    const index = new ArtifactIndex(specsRoot);
    await index.refresh();
    if (!index.get(slug)) throw new CommandError("not-found", `No artifact with slug "${slug}"`);
    const relationships = index.relationshipsOf(slug).filter((r) => r.exists);

    // Only relationships defined in another artifact's file block deletion.
    // Links in the artifact's own markdown are removed when the files are deleted.
    const blocking = relationships.filter((r) => r.definedBy !== slug);

    // entry.file is now the full specsRoot-relative path, e.g. artifacts/entity/entity-a.v1.md
    const inGraph = new Set(index.all().map((e) => e.file));
    const specs = (await listSpecs(specsRoot)).map((s) => s.path);
    const own: string[] = [];
    for (const path of specs) {
      // Extract filename from any depth under artifacts/
      if (!path.startsWith("artifacts/")) continue;
      const fileName = path.slice(path.lastIndexOf("/") + 1);
      const m = ARTIFACT_FILE_NAME.exec(fileName);
      if (m && m[1] === slug) own.push(path);
    }
    const others = specs.filter((p) => !own.includes(p) && !inGraph.has(p));
    const loose: string[] = [];
    for (let i = 0; i < others.length; i += BATCH) {
      await Promise.all(
        others.slice(i, i + BATCH).map(async (path) => {
          const text = await readFile(join(specsRoot, path), "utf8");
          const hasLink = extractArtifactLinks(text).some((l) => l.slug === slug);
          const hasStepRef = isStoryStepPath(path) && splitFrontmatter(text).data.artifactSlug === slug;
          if (hasLink || hasStepRef) loose.push(path);
        }),
      );
    }
    loose.sort();

    const deletable = blocking.length === 0;
    const result: DeleteArtifactResult = {
      slug,
      deletable,
      deleted: false,
      dryRun,
      files: own.sort(),
      relationships,
      looseReferences: loose,
    };
    if (dryRun) return result;
    if (!deletable) {
      const list = blocking.map((r) => `${r.direction} "${r.label}" ${r.slug}`).join(", ");
      throw new CommandError(
        "conflict",
        `Artifact "${slug}" is referenced by ${blocking.length} other artifact(s) and cannot be deleted: ${list}`,
      );
    }
    await Promise.all(own.map((path) => unlink(join(specsRoot, path))));
    return { ...result, deleted: true };
  });
}
