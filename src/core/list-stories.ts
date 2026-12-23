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
  const entries = index.all();
  const items = await Promise.all(
    entries.map(async (e) => ({
      id: e.id,
      name: e.name,
      category: e.category,
      stepCount: await index.countSteps(e),
    })),
  );
  return { items };
}
