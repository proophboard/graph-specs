import type { MoveArtifactResult } from "../shared/types.js";
import { toKebabCase } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";
import { moveArtifact } from "./move-artifact.js";

export interface RenameArtifactInput {
  /** Current slug of the artifact. */
  slug?: unknown;
  /** New name. The new slug is `<type-kebab>-<new-name-kebab>`. */
  name?: unknown;
  /** Only compute and return the changes, write nothing. */
  dryRun?: unknown;
}

const FIELDS = new Set(["slug", "name", "dryRun"]);

/** Command: Rename Artifact. Changes the slug and updates all links to the artifact. See `moveArtifact`. */
export async function renameArtifact(specsRoot: string, input: RenameArtifactInput): Promise<MoveArtifactResult> {
  const unknown = Object.keys(input).filter((k) => !FIELDS.has(k));
  if (unknown.length > 0) {
    throw new CommandError("validation", `Unsupported field(s): ${unknown.join(", ")} (rename accepts slug, name, dryRun)`);
  }
  if (typeof input.name !== "string" || toKebabCase(input.name) === "") {
    throw new CommandError("validation", "name is required and must contain letters or digits");
  }
  return moveArtifact(specsRoot, { slug: input.slug, newName: input.name, dryRun: input.dryRun });
}
