import type { StoryStep } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { readStepFile, writeStepFile } from "./story-helpers.js";
import { parseStepLocation, stepPathFor, assertStoryBranchExists } from "./story-paths.js";

export interface SetStoryFinishInput {
  storyId?: unknown;
  step?: unknown;
  /** Branch path of the step; omit or "" for the main path. */
  branch?: unknown;
  /** Set to true to mark as finish, false to clear. Defaults to true. */
  isFinish?: unknown;
}

/**
 * Command: Set Story Finish.
 * Marks (or unmarks) a step as the finish of its branch by setting the
 * `isFinish` frontmatter flag. Any step can carry the flag; conventionally
 * this is the last step of the branch.
 */
export async function setStoryFinish(specsRoot: string, input: SetStoryFinishInput): Promise<StoryStep> {
  const loc = parseStepLocation(input);
  const isFinish = input.isFinish === undefined ? true : Boolean(input.isFinish);

  await assertStoryBranchExists(specsRoot, loc);

  const absPath = stepPathFor(specsRoot, loc);
  const existing = await readStepFile(absPath);
  if (!existing) {
    throw new CommandError(
      "not-found",
      `Step ${loc.step} of branch "${loc.branch || "main"}" of story "${input.storyId}" does not exist`,
    );
  }

  await writeStepFile(absPath, { ...existing, isFinish });

  return {
    index: loc.step,
    artifactSlug: existing.artifactSlug,
    content: existing.content,
    branch: loc.branch,
    forkedFrom: existing.forkedFrom,
    branchStarts: existing.branchStarts,
    joinsInto: existing.joinsInto,
    joinedBy: existing.joinedBy,
    isFinish,
  };
}
