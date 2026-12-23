import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { stat } from "node:fs/promises";
import type { StoryStep } from "../shared/types.js";
import { CommandError } from "./errors.js";
import {
  branchIndexPath,
  MAIN_BRANCH,
  STEP_FILE_RE,
  splitStoryId,
  stepFileName,
  storyIndexPath,
  writeStepFile,
} from "./story-helpers.js";
import { stepsDirFor } from "./story-paths.js";

export interface AddStepInput {
  storyId?: unknown;
  artifactSlug?: unknown;
  content?: unknown;
  /** Branch path to append the step to; omit or "" for the main path. */
  branch?: unknown;
}

/**
 * Command: Add Step.
 * Appends a new step to the main path (or the given branch) by writing the
 * next numbered file in its steps/ folder. Rejects if the story (or branch)
 * doesn't exist.
 */
export async function addStep(specsRoot: string, input: AddStepInput): Promise<StoryStep> {
  const { storyId, artifactSlug, content = "", branch = MAIN_BRANCH } = input;
  if (typeof storyId !== "string" || !storyId.includes("/")) {
    throw new CommandError("validation", "storyId must be a valid story id (<category>/<name>)");
  }
  if (typeof artifactSlug !== "string" || artifactSlug.trim() === "") {
    throw new CommandError("validation", "artifactSlug is required");
  }
  if (typeof content !== "string") {
    throw new CommandError("validation", "content must be a string");
  }
  if (typeof branch !== "string") {
    throw new CommandError("validation", "branch must be a string branch path");
  }

  const [categoryKebab, nameKebab] = splitStoryId(storyId);

  // Verify the story exists.
  try {
    await stat(storyIndexPath(specsRoot, categoryKebab, nameKebab));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Story "${storyId}" does not exist`);
    }
    throw err;
  }

  // Verify the branch exists (branches carry an index.md of their own).
  if (branch !== MAIN_BRANCH) {
    try {
      await stat(branchIndexPath(specsRoot, categoryKebab, nameKebab, branch));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new CommandError("not-found", `Branch "${branch}" of story "${storyId}" does not exist`);
      }
      throw err;
    }
  }

  const stepsDir = stepsDirFor(specsRoot, categoryKebab, nameKebab, branch);
  await mkdir(stepsDir, { recursive: true });

  // Find the next index.
  let entries: string[];
  try {
    entries = await readdir(stepsDir);
  } catch {
    entries = [];
  }
  const existing = entries
    .filter((n) => STEP_FILE_RE.test(n))
    .map((n) => Number(n.slice(0, 3)))
    .filter((n) => !isNaN(n));
  const nextIndex = existing.length > 0 ? Math.max(...existing) + 1 : 1;

  if (nextIndex > 999) {
    throw new CommandError("validation", "A branch cannot have more than 999 steps");
  }

  const absPath = join(stepsDir, stepFileName(nextIndex));
  await writeStepFile(absPath, {
    artifactSlug: artifactSlug.trim(),
    content,
    forkedFrom: null,
    branchStarts: [],
    joinsInto: null,
    joinedBy: [],
    isFinish: false,
  });

  return {
    index: nextIndex,
    artifactSlug: artifactSlug.trim(),
    content,
    branch,
    forkedFrom: null,
    branchStarts: [],
    joinsInto: null,
    joinedBy: [],
    isFinish: false,
  };
}
