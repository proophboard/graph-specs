import { readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { CommandError } from "./errors.js";
import { STEP_FILE_RE, splitStoryId, stepFileName, storyStepsDir } from "./story-helpers.js";

export interface RemoveStepInput {
  storyId?: unknown;
  step?: unknown;
}

export interface RemoveStepResult {
  storyId: string;
  /** The step that was targeted. */
  removedFrom: number;
  /** All step indices that were deleted (the target and every following step). */
  removedSteps: number[];
}

/**
 * Command: Remove Step.
 * Deletes the target step and all following steps (N, N+1, … to end).
 * This keeps the remaining steps contiguous from 001 without renumbering.
 */
export async function removeStep(specsRoot: string, input: RemoveStepInput): Promise<RemoveStepResult> {
  const { storyId, step } = input;
  if (typeof storyId !== "string" || !storyId.includes("/")) {
    throw new CommandError("validation", "storyId must be a valid story id (<category>/<name>)");
  }
  const stepNum = typeof step === "number" ? step : typeof step === "string" ? Number(step) : NaN;
  if (!Number.isInteger(stepNum) || stepNum < 1 || stepNum > 999) {
    throw new CommandError("validation", "step must be an integer between 1 and 999");
  }

  const [categoryKebab, nameKebab] = splitStoryId(storyId);
  const stepsDir = storyStepsDir(specsRoot, categoryKebab, nameKebab);

  // Verify the target step exists.
  let entries: string[];
  try {
    entries = await readdir(stepsDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Step ${stepNum} of story "${storyId}" does not exist`);
    }
    throw err;
  }

  const existing = entries
    .filter((n) => STEP_FILE_RE.test(n))
    .map((n) => Number(n.slice(0, 3)))
    .filter((n) => !isNaN(n))
    .sort((a, b) => a - b);

  if (!existing.includes(stepNum)) {
    throw new CommandError("not-found", `Step ${stepNum} of story "${storyId}" does not exist`);
  }

  const toRemove = existing.filter((n) => n >= stepNum);
  await Promise.all(
    toRemove.map((n) => unlink(join(stepsDir, stepFileName(n))).catch(() => undefined)),
  );

  return { storyId, removedFrom: stepNum, removedSteps: toRemove };
}
