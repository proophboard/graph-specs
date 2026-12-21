import type { StorySummary } from "../shared/types.js";
import type { StoryIndex } from "./story-index.js";

export interface StoryList {
  items: StorySummary[];
}

/**
 * Command: List Stories.
 * Returns all stories sorted by id, after refreshing the index.
 */
export async function listStories(index: StoryIndex): Promise<StoryList> {
  await index.refresh();
  return {
    items: index.all().map((e) => ({ id: e.id, name: e.name, category: e.category })),
  };
}
