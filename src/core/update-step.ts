import { join } from "node:path";
import type { StoryStep } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { splitStoryId, stepFileName, storyStepsDir, readStepFile, writeStepFile } from "./story-helpers.js";

export interface UpdateStepInput {
  storyId?: unknown;
  step?: unknown;
  content?: unknown;
}

/**
 * Command: Update Step.
 * Rewrites the markdown body of a step file, preserving the artifactSlug frontmatter.
 */
export async function updateStep(specsRoot: string, input: UpdateStepInput): Promise<StoryStep> {
  const { storyId, step, content } = input;
  if (typeof storyId !== "string" || !storyId.includes("/")) {
    throw new CommandError("validation", "storyId must be a valid story id (<category>/<name>)");
  }
  const stepNum = typeof step === "number" ? step : typeof step === "string" ? Number(step) : NaN;
  if (!Number.isInteger(stepNum) || stepNum < 1 || stepNum > 999) {
    throw new CommandError("validation", "step must be an integer between 1 and 999");
  }
  if (typeof content !== "string") {
    throw new CommandError("validation", "content must be a string");
  }

  const [categoryKebab, nameKebab] = splitStoryId(storyId);
  const stepsDir = storyStepsDir(specsRoot, categoryKebab, nameKebab);
  const absPath = join(stepsDir, stepFileName(stepNum));

  const existing = await readStepFile(absPath);
  if (!existing) {
    throw new CommandError("not-found", `Step ${stepNum} of story "${storyId}" does not exist`);
  }

  await writeStepFile(absPath, existing.artifactSlug, content);

  return { index: stepNum, artifactSlug: existing.artifactSlug, content };
}
