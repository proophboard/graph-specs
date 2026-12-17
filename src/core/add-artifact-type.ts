import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactType } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { ICON_NAMES } from "./icon-names.js";

const ICONS = new Set(ICON_NAMES);
const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** "Order Item" / "OrderItem" / "order_item" -> "order-item" */
export function toKebabCase(name: string): string {
  return name
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function validateColor(color: unknown): string {
  if (typeof color !== "string" || !HEX_COLOR.test(color.trim())) {
    throw new CommandError("validation", "color must be a hex color code like #3b82f6 or #fff");
  }
  return color.trim().toLowerCase();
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

export function validateArtifactType(input: Partial<Record<keyof ArtifactType, unknown>>): ArtifactType {
  const { name } = input;
  if (typeof name !== "string" || toKebabCase(name) === "") {
    throw new CommandError("validation", "name is required and must contain letters or digits");
  }
  return { name: name.trim(), color: validateColor(input.color), icon: validateIcon(input.icon) };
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
