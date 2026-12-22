/**
 * Branch-aware step path helpers for the story command modules.
 * Keeps branch-path validation and story/branch existence checks in one place.
 */

import { stat } from "node:fs/promises";
import { join } from "node:path";
import { CommandError } from "./errors.js";
import {
  branchIndexPath,
  branchStepsDir,
  MAIN_BRANCH,
  splitStoryId,
  stepFileName,
  storyIndexPath,
  storyStepsDir,
} from "./story-helpers.js";

/** Validated story/branch location of a step command input. */
export interface StepLocation {
  categoryKebab: string;
  nameKebab: string;
  /** Branch path; "" is the main path. */
  branch: string;
  /** Validated step index (1..999). */
  step: number;
}

/** Branch path shape: kebab-case segments joined with "/", or "" for the main path. */
const BRANCH_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validBranchPath(branch: string): boolean {
  if (branch === MAIN_BRANCH) return true;
  return branch.split("/").every((seg) => BRANCH_SEGMENT.test(seg));
}

/**
 * Validates and resolves the shared input shape of step commands:
 * storyId, branch (optional, defaults to the main path) and step index.
 * Throws CommandError(validation) on bad shapes.
 */
export function parseStepLocation(input: {
  storyId?: unknown;
  branch?: unknown;
  step?: unknown;
}): StepLocation {
  const { storyId, branch, step } = input;
  if (typeof storyId !== "string" || !storyId.includes("/")) {
    throw new CommandError("validation", "storyId must be a valid story id (<category>/<name>)");
  }
  const branchPath = typeof branch === "string" ? branch : MAIN_BRANCH;
  if (!validBranchPath(branchPath)) {
    throw new CommandError("validation", 'branch must be a branch path like "checkout/gold-path", or "" for the main path');
  }
  const stepNum = typeof step === "number" ? step : typeof step === "string" ? Number(step) : NaN;
  if (!Number.isInteger(stepNum) || stepNum < 1 || stepNum > 999) {
    throw new CommandError("validation", "step must be an integer between 1 and 999");
  }
  const [categoryKebab, nameKebab] = splitStoryId(storyId);
  return { categoryKebab, nameKebab, branch: branchPath, step: stepNum };
}

/** Steps dir for the main path or a branch. */
export function stepsDirFor(
  specsRoot: string,
  categoryKebab: string,
  nameKebab: string,
  branch: string,
): string {
  return branch === MAIN_BRANCH
    ? storyStepsDir(specsRoot, categoryKebab, nameKebab)
    : branchStepsDir(specsRoot, categoryKebab, nameKebab, branch);
}

/** Absolute step file path for the given location. */
export function stepPathFor(specsRoot: string, loc: StepLocation): string {
  return join(stepsDirFor(specsRoot, loc.categoryKebab, loc.nameKebab, loc.branch), stepFileName(loc.step));
}

/** Validates that the story and (for branches) the branch folder exist. */
export async function assertStoryBranchExists(
  specsRoot: string,
  loc: { categoryKebab: string; nameKebab: string; branch: string },
): Promise<void> {
  try {
    await stat(storyIndexPath(specsRoot, loc.categoryKebab, loc.nameKebab));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Story "${loc.categoryKebab}/${loc.nameKebab}" does not exist`);
    }
    throw err;
  }
  if (loc.branch !== MAIN_BRANCH) {
    try {
      await stat(branchIndexPath(specsRoot, loc.categoryKebab, loc.nameKebab, loc.branch));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new CommandError("not-found", `Branch "${loc.branch}" of story "${loc.categoryKebab}/${loc.nameKebab}" does not exist`);
      }
      throw err;
    }
  }
}
