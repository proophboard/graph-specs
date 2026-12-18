import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TagConfig, TagEffect } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { validateColor, validateIcon } from "./add-artifact-type.js";
import { toKebabCase } from "../shared/kebab.js";

export { toKebabCase };

const TAG_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const VALID_EFFECTS = new Set<TagEffect>([
  "override-color",
  "pulse",
  "dashed-edges",
  "animated-edges",
  "dim",
  "outline-only",
]);

export function validateTagName(name: unknown): string {
  if (typeof name !== "string" || !TAG_NAME_RE.test(name.trim())) {
    throw new CommandError(
      "validation",
      `tag name must start with a letter or underscore and contain only letters, digits and underscores (got ${JSON.stringify(name)})`,
    );
  }
  return name.trim();
}

export function validateEffects(effects: unknown): TagEffect[] | undefined {
  if (effects === undefined || effects === null) return undefined;
  if (!Array.isArray(effects)) throw new CommandError("validation", "effects must be an array");
  const result: TagEffect[] = [];
  for (const e of effects) {
    if (!VALID_EFFECTS.has(e as TagEffect)) {
      throw new CommandError(
        "validation",
        `unknown effect "${e}". Valid effects: ${[...VALID_EFFECTS].join(", ")}`,
      );
    }
    if (!result.includes(e as TagEffect)) result.push(e as TagEffect);
  }
  return result.length > 0 ? result : undefined;
}

export function validateTagConfig(input: Partial<Record<string, unknown>>): TagConfig {
  const name = validateTagName(input.name);
  const tag: TagConfig = { name };
  if (input.color !== undefined && input.color !== "") tag.color = validateColor(input.color);
  if (input.icon !== undefined && input.icon !== "") tag.icon = validateIcon(input.icon);
  const effects = validateEffects(input.effects);
  if (effects !== undefined) tag.effects = effects;
  return tag;
}

/**
 * Command: Add Tag Config.
 * Writes `<specsRoot>/tags/<kebab-name>.json`. Fails if the file already exists.
 */
export async function addTag(
  specsRoot: string,
  input: Partial<Record<string, unknown>>,
): Promise<TagConfig & { file: string }> {
  const tag = validateTagConfig(input);
  const file = `${toKebabCase(tag.name)}.json`;
  const tagsDir = join(specsRoot, "tags");
  await mkdir(tagsDir, { recursive: true });
  try {
    await writeFile(join(tagsDir, file), JSON.stringify(tag, null, 2) + "\n", { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      throw new CommandError("conflict", `A tag config named "${tag.name}" already exists (tags/${file})`);
    }
    throw err;
  }
  return { ...tag, file };
}
