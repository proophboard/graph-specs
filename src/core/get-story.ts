import type { StoryDetail } from "../shared/types.js";
import type { StoryIndex } from "./story-index.js";
import { CommandError } from "./errors.js";

export interface GetStoryInput {
  id?: unknown;
}

/**
 * Command: Get Story.
 * Returns full story detail (description + steps) for the given story id.
 */
export async function getStory(index: StoryIndex, input: GetStoryInput): Promise<StoryDetail> {
  const { id } = input;
  if (typeof id !== "string") {
    throw new CommandError("validation", "id is required");
  }
  await index.refresh();
  const entry = index.get(id);
  if (!entry) {
    throw new CommandError("not-found", `Story "${id}" does not exist`);
  }
  return index.readDetail(entry);
}
