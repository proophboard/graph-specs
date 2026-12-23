import { mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";import type { StoryBranch, StoryStep } from "../shared/types.js";
import { toKebabCase } from "../shared/kebab.js";
import { CommandError } from "./errors.js";
import {
  branchIndexPath,
  branchStepsDir,
  MAIN_BRANCH,
  readStepFile,
  renderStoryIndex,
  splitStoryId,
  stepFileName,
  storyDir,
  storyIndexPath,
  walkStoryBranches,
  writeStepFile,
} from "./story-helpers.js";

export interface AddBranchInput {
  storyId?: unknown;
  /** Display name of the new branch; must kebab-case to a non-empty folder segment. */
  name?: unknown;
  /** Target slug of the branch's starting step (an outgoing neighbor of the fork step's artifact). */
  artifactSlug?: unknown;
  /** Branch path the new branch forks from; omit or "" for the main path. */
  fromBranch?: unknown;
  /** Step index within `fromBranch` the new branch forks at. */
  fromStep?: unknown;
  /** Optional markdown body for the branch's first step. */
  content?: unknown;
}

export interface AddBranchResult {
  storyId: string;
  branch: StoryBranch;
  /** The created starting step. */
  step: StoryStep;
}

/**
 * Command: Add Branch.
 * Creates `stories/<id>/branches/<name>/` with an index.md and a first step
 * referencing the chosen artifact. The fork step (in the parent path) records the
 * new branch in its `branchStarts` frontmatter; the new first step records the
 * fork in `forkedFrom`. Branch names are unique across the whole story.
 */
export async function addBranch(specsRoot: string, input: AddBranchInput): Promise<AddBranchResult> {
  const { storyId, name, artifactSlug, content = "" } = input;
  const fromBranch = typeof input.fromBranch === "string" ? input.fromBranch : MAIN_BRANCH;
  const fromStepRaw = input.fromStep;

  if (typeof storyId !== "string" || !storyId.includes("/")) {
    throw new CommandError("validation", "storyId must be a valid story id (<category>/<name>)");
  }
  if (typeof name !== "string" || toKebabCase(name) === "") {
    throw new CommandError("validation", "name is required and must contain letters or digits");
  }
  if (typeof artifactSlug !== "string" || artifactSlug.trim() === "") {
    throw new CommandError("validation", "artifactSlug is required");
  }
  if (typeof content !== "string") {
    throw new CommandError("validation", "content must be a string");
  }
  const fromStepNum = typeof fromStepRaw === "number" ? fromStepRaw : typeof fromStepRaw === "string" ? Number(fromStepRaw) : NaN;
  if (!Number.isInteger(fromStepNum) || fromStepNum < 1 || fromStepNum > 999) {
    throw new CommandError("validation", "fromStep must be an integer between 1 and 999");
  }
  const seg = toKebabCase(name);
  const segRe = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  if (!segRe.test(seg)) {
    throw new CommandError("validation", "branch name must be kebab-case-able");
  }

  const [categoryKebab, nameKebab] = splitStoryId(storyId);

  // Story must exist.
  try {
    await stat(storyIndexPath(specsRoot, categoryKebab, nameKebab));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Story "${storyId}" does not exist`);
    }
    throw err;
  }

  // Parent branch must exist (only non-main branches have an index.md).
  if (fromBranch !== MAIN_BRANCH) {
    try {
      await stat(branchIndexPath(specsRoot, categoryKebab, nameKebab, fromBranch));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new CommandError("not-found", `Branch "${fromBranch}" of story "${storyId}" does not exist`);
      }
      throw err;
    }
  }

  const storyDirAbs = storyDir(specsRoot, categoryKebab, nameKebab);

  // Resolve the fork step file to validate it exists.
  const parentStepsDir =
    fromBranch === MAIN_BRANCH
      ? join(storyDirAbs, "steps")
      : branchStepsDir(specsRoot, categoryKebab, nameKebab, fromBranch);
  const forkStepPath = join(parentStepsDir, stepFileName(fromStepNum));
  const forkStep = await readStepFile(forkStepPath);
  if (!forkStep) {
    throw new CommandError("not-found", `Step ${fromStepNum} of branch "${fromBranch || "main"}" of story "${storyId}" does not exist`);
  }

  // Branch path: parent path + new segment. Unique across the whole story
  // (all branch folder names under any branches/ folder are one namespace).
  const branchPath = fromBranch === MAIN_BRANCH ? seg : `${fromBranch}/${seg}`;

  const existingPaths = new Set((await walkStoryBranches(storyDirAbs)).map((b) => b.path));
  if (existingPaths.has(branchPath)) {
    throw new CommandError("conflict", `A branch "${branchPath}" already exists in story "${storyId}"`);
  }
  // Uniqueness rule: folder segment alone must be unique story-wide too.
  const takenSegments = new Set<string>();
  for (const p of existingPaths) {
    for (const s of p.split("/")) takenSegments.add(s);
  }
  if (takenSegments.has(seg)) {
    throw new CommandError("conflict", `Branch name "${name}" is already used in story "${storyId}"`);
  }

  // Create the branch folder with its index.md and first step.
  const branchStepsAbsDir = branchStepsDir(specsRoot, categoryKebab, nameKebab, branchPath);
  await mkdir(branchStepsAbsDir, { recursive: true });
  await writeFile(branchIndexPath(specsRoot, categoryKebab, nameKebab, branchPath), renderStoryIndex(name.trim(), ""), { flag: "wx" });
  await writeStepFile(join(branchStepsAbsDir, stepFileName(1)), {
    artifactSlug: artifactSlug.trim(),
    content,
    forkedFrom: { branch: fromBranch, step: fromStepNum },
    branchStarts: [],
    joinsInto: null,
    joinedBy: [],
    isFinish: false,
  });

  // Record the fork on the parent step file (append to branchStarts).
  const updatedFork = {
    ...forkStep,
    branchStarts: [...forkStep.branchStarts, branchPath],
  };
  await writeStepFile(forkStepPath, updatedFork);

  return {
    storyId,
    branch: { path: branchPath, name: name.trim() },
    step: {
      index: 1,
      artifactSlug: artifactSlug.trim(),
      content,
      branch: branchPath,
      forkedFrom: { branch: fromBranch, step: fromStepNum },
      branchStarts: [],
      joinsInto: null,
      joinedBy: [],
      isFinish: false,
    },
  };
}
