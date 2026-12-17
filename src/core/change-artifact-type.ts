import type { MoveArtifactResult } from "../shared/types.js";
import { toKebabCase } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";
import { moveArtifact } from "./move-artifact.js";

export interface ChangeArtifactTypeInput {
  /** Current slug of the artifact. */
  slug?: unknown;
  /** Name of an existing artifact type. The new slug is `<new-type-kebab>-<name-kebab>`. */
  type?: unknown;
  /** Only compute and return the changes, write nothing. */
  dryRun?: unknown;
}

const FIELDS = new Set(["slug", "type", "dryRun"]);

/** Command: Change Artifact Type. Changes the slug and updates all links to the artifact. See `moveArtifact`. */
export async function changeArtifactType(specsRoot: string, input: ChangeArtifactTypeInput): Promise<MoveArtifactResult> {
  const unknown = Object.keys(input).filter((k) => !FIELDS.has(k));
  if (unknown.length > 0) {
    throw new CommandError("validation", `Unsupported field(s): ${unknown.join(", ")} (accepts slug, type, dryRun)`);
  }
  if (typeof input.type !== "string" || toKebabCase(input.type) === "") {
    throw new CommandError("validation", "type is required");
  }
  return moveArtifact(specsRoot, { slug: input.slug, newType: input.type, dryRun: input.dryRun });
}
