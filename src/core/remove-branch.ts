import { rm, stat } from "node:fs/promises";
import { CommandError } from "./errors.js";
import {
  branchDir,
  branchIndexPath,
  MAIN_BRANCH,
  scrubStoryRefs,
  storyDir,
  splitStoryId,
  storyIndexPath,
  walkStoryBranches,
} from "./story-helpers.js";

export interface RemoveBranchInput {
  storyId?: unknown;
  /** Branch path to remove. "" (the main path) is rejected. */
  branch?: unknown;
}

export interface RemoveBranchResult {
  storyId: string;
  /** The removed branch path. */
  branch: string;
  /** Sub-branch paths removed together with it (nested folders). */
  removedBranches: string[];
  /** Step refs whose dangling fork/join frontmatter entries were scrubbed. */
  scrubbedRefs: { branch: string; step: number }[];
}

/**
 * Command: Remove Branch.
 * Deletes the branch folder including its steps and sub-branches, then scrubs
 * dangling fork/join references from the remaining step files of the story.
 */
export async function removeBranch(specsRoot: string, input: RemoveBranchInput): Promise<RemoveBranchResult> {
  const { storyId, branch } = input;
  if (typeof storyId !== "string" || !storyId.includes("/")) {
    throw new CommandError("validation", "storyId must be a valid story id (<category>/<name>)");
  }
  if (typeof branch !== "string" || branch === MAIN_BRANCH) {
    throw new CommandError("validation", "branch must be a branch path; the main path cannot be removed");
  }

  const [categoryKebab, nameKebab] = splitStoryId(storyId);

  try {
    await stat(storyIndexPath(specsRoot, categoryKebab, nameKebab));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Story "${storyId}" does not exist`);
    }
    throw err;
  }

  try {
    await stat(branchIndexPath(specsRoot, categoryKebab, nameKebab, branch));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Branch "${branch}" of story "${storyId}" does not exist`);
    }
    throw err;
  }

  const storyDirAbs = storyDir(specsRoot, categoryKebab, nameKebab);

  // Sub-branches live inside the branch folder (branches/<b>/branches/<sub>);
  // collect their paths first for the result, then remove the whole folder.
  const all = await walkStoryBranches(storyDirAbs);
  const removedBranches = all
    .filter((b) => b.path === branch || b.path.startsWith(`${branch}/`))
    .map((b) => b.path);

  const branchAbsDir = branchDir(specsRoot, categoryKebab, nameKebab, branch);
  await rm(branchAbsDir, { recursive: true, force: true });

  const scrubbedRefs = await scrubStoryRefs(storyDirAbs);

  return { storyId, branch, removedBranches, scrubbedRefs };
}
