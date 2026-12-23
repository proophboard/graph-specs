import type { StoryStep } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { readStepFile, writeStepFile } from "./story-helpers.js";
import { parseStepLocation, stepPathFor, assertStoryBranchExists } from "./story-paths.js";

export interface UpdateStepInput {
  storyId?: unknown;
  step?: unknown;
  content?: unknown;
  /** Branch path of the step; omit or "" for the main path. */
  branch?: unknown;
}

/** Loads a step file and rewrites its markdown body, keeping all frontmatter refs. */
export async function updateStep(specsRoot: string, input: UpdateStepInput): Promise<StoryStep> {
  const loc = parseStepLocation(input);
  const { content } = input;
  if (typeof content !== "string") {
    throw new CommandError("validation", "content must be a string");
  }

  await assertStoryBranchExists(specsRoot, loc);

  const absPath = stepPathFor(specsRoot, loc);

  const existing = await readStepFile(absPath);
  if (!existing) {
    throw new CommandError("not-found", `Step ${loc.step} of branch "${loc.branch || "main"}" of story "${input.storyId}" does not exist`);
  }

  await writeStepFile(absPath, { ...existing, content });

  return {
    index: loc.step,
    artifactSlug: existing.artifactSlug,
    content,
    branch: loc.branch,
    forkedFrom: existing.forkedFrom,
    branchStarts: existing.branchStarts,
    joinsInto: existing.joinsInto,
    joinedBy: existing.joinedBy,
    isFinish: existing.isFinish,
  };
}
