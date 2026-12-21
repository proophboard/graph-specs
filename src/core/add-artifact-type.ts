import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactType } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { TYPE_COLORS, isTypeColor } from "../shared/palette.js";
import { toKebabCase } from "../shared/kebab.js";
import { ICON_NAMES } from "./icon-names.js";

export { toKebabCase };

const ICONS = new Set(ICON_NAMES);

/** A color is a palette token such as "blue-200" (see shared/palette.ts). Case-insensitive on input. */
export function validateColor(color: unknown): string {
  const value = typeof color === "string" ? color.trim().toLowerCase() : color;
  if (!isTypeColor(value)) {
    throw new CommandError(
      "validation",
      `color must be a palette color: ${TYPE_COLORS.join(", ")} (got ${JSON.stringify(color)})`,
    );
  }
  return value;
}

export function validateIcon(icon: unknown): string {
  if (typeof icon !== "string" || !ICONS.has(icon.trim())) {
    throw new CommandError(
      "validation",
      `icon must be a lucide icon name in PascalCase, e.g. "ShoppingCart" (got ${JSON.stringify(icon)})`,
    );
  }
  return icon.trim();
}

export function validateCategory(category: unknown): string | undefined {
  if (category === undefined || category === null || category === "") return undefined;
  if (typeof category !== "string") throw new CommandError("validation", "category must be a string");
  const trimmed = category.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function validateArtifactType(input: Partial<Record<keyof ArtifactType, unknown>>): ArtifactType {
  const { name } = input;
  if (typeof name !== "string" || toKebabCase(name) === "") {
    throw new CommandError("validation", "name is required and must contain letters or digits");
  }
  const type: ArtifactType = { name: name.trim(), color: validateColor(input.color), icon: validateIcon(input.icon) };
  const category = validateCategory(input.category);
  if (category !== undefined) type.category = category;
  return type;
}

/**
 * Command: Add Artifact Type.
 * Writes `<specsRoot>/types/<kebab-name>.json`. Names are unique across all types because the
 * kebab-case name is the file name; an existing file is never overwritten.
 */
export async function addArtifactType(
  specsRoot: string,
  input: Partial<Record<keyof ArtifactType, unknown>>,
): Promise<ArtifactType & { file: string }> {
  const type = validateArtifactType(input);
  const file = `${toKebabCase(type.name)}.json`;
  const typesDir = join(specsRoot, "types");
  await mkdir(typesDir, { recursive: true });
  try {
    // "wx": fail if the file exists, so concurrent calls cannot overwrite each other.
    await writeFile(join(typesDir, file), JSON.stringify(type, null, 2) + "\n", { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      throw new CommandError("conflict", `An artifact type named "${type.name}" already exists (types/${file})`);
    }
    throw err;
  }
  return { ...type, file };
}
