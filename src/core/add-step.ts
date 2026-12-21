import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { StoryStep } from "../shared/types.js";
import { CommandError } from "./errors.js";
import {
  STEP_FILE_RE,
  splitStoryId,
  stepFileName,
  storyIndexPath,
  storyStepsDir,
  writeStepFile,
} from "./story-helpers.js";
import { stat } from "node:fs/promises";

export interface AddStepInput {
  storyId?: unknown;
  artifactSlug?: unknown;
  content?: unknown;
}

/**
 * Command: Add Step.
 * Appends a new step to the story by writing the next numbered file in
 * `stories/<id>/steps/`. Rejects if the story doesn't exist.
 */
export async function addStep(specsRoot: string, input: AddStepInput): Promise<StoryStep> {
  const { storyId, artifactSlug, content = "" } = input;
  if (typeof storyId !== "string" || !storyId.includes("/")) {
    throw new CommandError("validation", "storyId must be a valid story id (<category>/<name>)");
  }
  if (typeof artifactSlug !== "string" || artifactSlug.trim() === "") {
    throw new CommandError("validation", "artifactSlug is required");
  }
  if (typeof content !== "string") {
    throw new CommandError("validation", "content must be a string");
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

  const stepsDir = storyStepsDir(specsRoot, categoryKebab, nameKebab);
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
    throw new CommandError("validation", "A story cannot have more than 999 steps");
  }

  const absPath = join(stepsDir, stepFileName(nextIndex));
  await writeStepFile(absPath, artifactSlug.trim(), content);

  return { index: nextIndex, artifactSlug: artifactSlug.trim(), content };
}
