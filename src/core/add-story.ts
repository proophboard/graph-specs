import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StorySummary } from "../shared/types.js";
import { toKebabCase } from "../shared/kebab.js";
import { CommandError } from "./errors.js";
import {
  storyDisplayCategory,
  storyIdFromParts,
  storyIndexPath,
  renderStoryIndex,
  storyDir,
} from "./story-helpers.js";

export interface AddStoryInput {
  name?: unknown;
  category?: unknown;
  content?: unknown;
}

/**
 * Command: Add Story.
 * Creates `stories/<category-kebab>/<name-kebab>/index.md` with frontmatter
 * (name) and optional markdown body. Throws conflict if the folder already exists.
 */
export async function addStory(specsRoot: string, input: AddStoryInput): Promise<StorySummary> {
  const { name, category, content = "" } = input;
  if (typeof name !== "string" || toKebabCase(name) === "") {
    throw new CommandError("validation", "name is required and must contain letters or digits");
  }
  if (typeof category !== "string" || toKebabCase(category) === "") {
    throw new CommandError("validation", "category is required and must contain letters or digits");
  }
  if (typeof content !== "string") {
    throw new CommandError("validation", "content must be a string");
  }

  const categoryKebab = toKebabCase(category);
  const nameKebab = toKebabCase(name);
  const id = storyIdFromParts(categoryKebab, nameKebab);
  const dir = storyDir(specsRoot, categoryKebab, nameKebab);
  const indexPath = storyIndexPath(specsRoot, categoryKebab, nameKebab);

  // Create the directory (and any parent), then write index.md exclusively.
  await mkdir(dir, { recursive: true });
  try {
    await writeFile(indexPath, renderStoryIndex(name.trim(), content), { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      throw new CommandError("conflict", `A story named "${name.trim()}" already exists in category "${category}" (id "${id}")`);
    }
    throw err;
  }

  return {
    id,
    name: name.trim(),
    category: storyDisplayCategory(categoryKebab),
    stepCount: 0,
  };
}
