import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactType } from "../shared/types.js";
import { toKebabCase, validateCategory, validateColor, validateIcon } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";

export interface UpdateArtifactTypeInput {
  /** Identifies the type (matched via its kebab-case file name). Cannot be changed. */
  name?: unknown;
  color?: unknown;
  icon?: unknown;
  /** Optional grouping label. Pass empty string to remove it. */
  category?: unknown;
}

const ALLOWED_FIELDS = new Set(["name", "color", "icon", "category"]);

/**
 * Command: Update Artifact Type.
 * Only `color` and `icon` can be updated. `name` identifies the type and is never changed
 * (it is also the file name); any other field is rejected.
 */
export async function updateArtifactType(
  specsRoot: string,
  input: UpdateArtifactTypeInput,
): Promise<ArtifactType & { file: string }> {
  const unknown = Object.keys(input).filter((k) => !ALLOWED_FIELDS.has(k));
  if (unknown.length > 0) {
    throw new CommandError(
      "validation",
      `Only color and icon can be updated; unsupported field(s): ${unknown.join(", ")}`,
    );
  }
  if (typeof input.name !== "string" || toKebabCase(input.name) === "") {
    throw new CommandError("validation", "name is required to identify the artifact type");
  }
  if (input.color === undefined && input.icon === undefined && input.category === undefined) {
    throw new CommandError("validation", "provide color, icon and/or category to update");
  }
  const color = input.color === undefined ? undefined : validateColor(input.color);
  const icon = input.icon === undefined ? undefined : validateIcon(input.icon);
  const category = input.category === undefined ? undefined : validateCategory(input.category);

  const file = `${toKebabCase(input.name)}.json`;
  const path = join(specsRoot, "types", file);
  let existing: ArtifactType;
  try {
    existing = JSON.parse(await readFile(path, "utf8")) as ArtifactType;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `No artifact type named "${input.name}" (types/${file})`);
    }
    throw err;
  }
  // Spread keeps the stored name (and any other stored properties) untouched.
  // Build updated: strip category if set to empty, otherwise merge.
  const { category: _oldCat, ...existingWithoutCat } = existing as ArtifactType & { category?: string };
  const updated: ArtifactType = {
    ...existingWithoutCat,
    ...(color !== undefined && { color }),
    ...(icon !== undefined && { icon }),
    // category from input wins; if not passed, preserve existing; undefined means remove
    ...(input.category !== undefined
      ? (category !== undefined ? { category } : {})
      : (_oldCat !== undefined ? { category: _oldCat } : {})),
  };
  await writeFile(path, JSON.stringify(updated, null, 2) + "\n");
  return { ...updated, file };
}
