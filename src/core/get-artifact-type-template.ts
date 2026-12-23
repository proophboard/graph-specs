import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { toKebabCase } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";

export interface GetArtifactTypeTemplateInput {
  /** Name of the artifact type. */
  name?: unknown;
}

export interface ArtifactTypeTemplate {
  /** Kebab-case name of the type. */
  type: string;
  /** Markdown content of the template. */
  content: string;
}

/** Path to the template file for a given type key (kebab-case name). */
export function templatePath(specsRoot: string, typeKey: string): string {
  return join(specsRoot, "types", `${typeKey}.template.md`);
}

/**
 * Read the template for an artifact type. Returns null if no template exists.
 * Does not require the type itself to exist; callers that need that check
 * should verify the type file separately.
 */
export async function readTemplate(specsRoot: string, typeKey: string): Promise<string | null> {
  try {
    return await readFile(templatePath(specsRoot, typeKey), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/**
 * Command: Get Artifact Type Template.
 * Returns the template content for the given artifact type.
 * Throws `not-found` if the type has no template.
 */
export async function getArtifactTypeTemplate(
  specsRoot: string,
  input: GetArtifactTypeTemplateInput,
): Promise<ArtifactTypeTemplate> {
  if (typeof input.name !== "string" || toKebabCase(input.name) === "") {
    throw new CommandError("validation", "name is required");
  }
  const key = toKebabCase(input.name);
  const content = await readTemplate(specsRoot, key);
  if (content === null) {
    throw new CommandError("not-found", `No template for artifact type "${input.name}" (types/${key}.template.md)`);
  }
  return { type: key, content };
}
