import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TagConfig } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { validateColor, validateIcon } from "./add-artifact-type.js";
import { validateEffects, validateTagName, toKebabCase } from "./add-tag.js";

export interface UpdateTagInput {
  /** Name of the tag to update (required to identify the file). */
  name: unknown;
  color?: unknown;
  icon?: unknown;
  effects?: unknown;
}

/**
 * Command: Update Tag Config.
 * Reads the existing file, merges the provided fields, writes back.
 * Pass `color: ""`, `icon: ""`, or `effects: []` to clear those fields.
 */
export async function updateTag(
  specsRoot: string,
  input: UpdateTagInput,
): Promise<TagConfig & { file: string }> {
  const name = validateTagName(input.name);
  const file = `${toKebabCase(name)}.json`;
  const path = join(specsRoot, "tags", file);

  let existing: TagConfig;
  try {
    existing = JSON.parse(await readFile(path, "utf8")) as TagConfig;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Tag config "${name}" not found (tags/${file})`);
    }
    throw err;
  }

  const updated: TagConfig = { ...existing };

  if (input.color !== undefined) {
    if (input.color === "" || input.color === null) {
      delete updated.color;
    } else {
      updated.color = validateColor(input.color);
    }
  }
  if (input.icon !== undefined) {
    if (input.icon === "" || input.icon === null) {
      delete updated.icon;
    } else {
      updated.icon = validateIcon(input.icon);
    }
  }
  if (input.effects !== undefined) {
    const effects = validateEffects(input.effects);
    if (effects === undefined) {
      delete updated.effects;
    } else {
      updated.effects = effects;
    }
  }

  await writeFile(path, JSON.stringify(updated, null, 2) + "\n");
  return { ...updated, file };
}
