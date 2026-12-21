import { rm, stat } from "node:fs/promises";
import { CommandError } from "./errors.js";
import { splitStoryId, storyDir, storyIndexPath } from "./story-helpers.js";

export interface RemoveStoryInput {
  id?: unknown;
}

export interface RemoveStoryResult {
  id: string;
  deleted: boolean;
}

/**
 * Command: Remove Story.
 * Deletes the entire story folder (`stories/<category>/<name>/`) including
 * all step files and index.md.
 */
export async function removeStory(specsRoot: string, input: RemoveStoryInput): Promise<RemoveStoryResult> {
  const { id } = input;
  if (typeof id !== "string" || !id.includes("/")) {
    throw new CommandError("validation", "id must be a valid story id (<category>/<name>)");
  }

  const [categoryKebab, nameKebab] = splitStoryId(id);

  // Verify the story exists before attempting deletion.
  try {
    await stat(storyIndexPath(specsRoot, categoryKebab, nameKebab));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Story "${id}" does not exist`);
    }
    throw err;
  }

  const dir = storyDir(specsRoot, categoryKebab, nameKebab);
  await rm(dir, { recursive: true, force: true });

  return { id, deleted: true };
}
