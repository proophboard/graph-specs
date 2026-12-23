import { unlink } from "node:fs/promises";
import { toKebabCase } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";
import { templatePath } from "./get-artifact-type-template.js";

export interface DeleteArtifactTypeTemplateInput {
  /** Name of the artifact type. */
  name?: unknown;
}

export interface DeleteArtifactTypeTemplateResult {
  /** Kebab-case name of the type. */
  type: string;
  /** Template file path relative to specsRoot (the file that was deleted). */
  file: string;
  deleted: boolean;
}

/**
 * Command: Delete Artifact Type Template.
 * Removes `<specsRoot>/types/<kebab-name>.template.md`.
 * Throws `not-found` if no template file exists.
 */
export async function deleteArtifactTypeTemplate(
  specsRoot: string,
  input: DeleteArtifactTypeTemplateInput,
): Promise<DeleteArtifactTypeTemplateResult> {
  if (typeof input.name !== "string" || toKebabCase(input.name) === "") {
    throw new CommandError("validation", "name is required");
  }
  const key = toKebabCase(input.name);
  const file = `types/${key}.template.md`;
  try {
    await unlink(templatePath(specsRoot, key));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `No template for artifact type "${input.name}" (${file})`);
    }
    throw err;
  }
  return { type: key, file, deleted: true };
}
