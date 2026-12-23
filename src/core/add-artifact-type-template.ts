import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { toKebabCase } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";
import { tokenizeTemplate } from "./template-binding.js";
import type { ArtifactType } from "../shared/types.js";

export interface AddArtifactTypeTemplateInput {
  /** Name of the artifact type. */
  name?: unknown;
  /** Markdown template content. May contain %% ... %% placeholders. */
  content?: unknown;
}

export interface ArtifactTypeTemplateResult {
  /** Kebab-case name of the type. */
  type: string;
  /** Template file path relative to specsRoot. */
  file: string;
  /** Template content that was saved. */
  content: string;
}

/**
 * Command: Add / Replace Artifact Type Template.
 * Writes (or replaces) `<specsRoot>/types/<kebab-name>.template.md`.
 * Requires the artifact type to exist. Validates that the template has
 * balanced `%%` markers so errors are caught at authoring time.
 */
export async function addArtifactTypeTemplate(
  specsRoot: string,
  input: AddArtifactTypeTemplateInput,
): Promise<ArtifactTypeTemplateResult> {
  if (typeof input.name !== "string" || toKebabCase(input.name) === "") {
    throw new CommandError("validation", "name is required");
  }
  if (typeof input.content !== "string") {
    throw new CommandError("validation", "content must be a string");
  }

  const key = toKebabCase(input.name);

  // Verify the type exists.
  const typePath = join(specsRoot, "types", `${key}.json`);
  try {
    const raw = await readFile(typePath, "utf8");
    JSON.parse(raw) as ArtifactType; // ensure valid JSON
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `No artifact type named "${input.name}" (types/${key}.json)`);
    }
    throw err;
  }

  // Validate that markers are balanced.
  try {
    tokenizeTemplate(input.content);
  } catch (e) {
    throw new CommandError("validation", (e as Error).message);
  }

  const file = `types/${key}.template.md`;
  await writeFile(join(specsRoot, file), input.content);
  return { type: key, file, content: input.content };
}
