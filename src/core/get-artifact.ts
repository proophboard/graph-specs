import type { ArtifactSummary } from "../shared/types.js";
import { ArtifactIndex } from "./artifact-index.js";
import { CommandError } from "./errors.js";
import { toSummary } from "./list-artifacts.js";

/** Query: Get Artifact. Latest version of one artifact by slug, with content and relationships. */
export async function getArtifact(
  index: ArtifactIndex,
  input: { slug?: unknown },
): Promise<ArtifactSummary & { content: string }> {
  if (typeof input.slug !== "string" || input.slug === "") {
    throw new CommandError("validation", "slug is required");
  }
  await index.refresh();
  const entry = index.get(input.slug);
  if (!entry) throw new CommandError("not-found", `No artifact with slug "${input.slug}"`);
  return { ...toSummary(index, entry), content: await index.readContent(entry) };
}
