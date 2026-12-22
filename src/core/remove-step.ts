import { readdir, rm, unlink } from "node:fs/promises";
import { join } from "node:path";
import { CommandError } from "./errors.js";
import {
  MAIN_BRANCH,
  readStepFile,
  STEP_FILE_RE,
  stepFileName,
  storyDir,
  scrubStoryRefs,
  walkStoryBranches,
} from "./story-helpers.js";
import { parseStepLocation, stepsDirFor, assertStoryBranchExists } from "./story-paths.js";

export interface RemoveStepInput {
  storyId?: unknown;
  step?: unknown;
  /** Branch path of the step; omit or "" for the main path. */
  branch?: unknown;
}

export interface RemoveStepResult {
  storyId: string;
  branch: string;
  /** The step that was targeted. */
  removedFrom: number;
  /** All step indices that were deleted within that branch (the target and every following step). */
  removedSteps: number[];
  /** Branch paths whose folders were cascade-deleted (branches starting at removed steps). */
  removedBranches: string[];
  /** Step refs whose dangling fork/join frontmatter entries were scrubbed. */
  scrubbedRefs: { branch: string; step: number }[];
}

/**
 * Command: Remove Step.
 * Deletes the target step and all following steps of the same branch (N, N+1, …).
 * Branches that start (fork) at any removed step are cascade-deleted with all
 * their sub-branches. Join references that lost one end are scrubbed from the
 * remaining step files so no dangling refs are left behind.
 */
export async function removeStep(specsRoot: string, input: RemoveStepInput): Promise<RemoveStepResult> {
  const loc = parseStepLocation(input);
  await assertStoryBranchExists(specsRoot, loc);

  const stepsDir = stepsDirFor(specsRoot, loc.categoryKebab, loc.nameKebab, loc.branch);

  // Verify the target step exists.
  let entries: string[];
  try {
    entries = await readdir(stepsDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Step ${loc.step} of branch "${loc.branch || "main"}" of story "${input.storyId}" does not exist`);
    }
    throw err;
  }

  const existing = entries
    .filter((n) => STEP_FILE_RE.test(n))
    .map((n) => Number(n.slice(0, 3)))
    .filter((n) => !isNaN(n))
    .sort((a, b) => a - b);

  if (!existing.includes(loc.step)) {
    throw new CommandError("not-found", `Step ${loc.step} of branch "${loc.branch || "main"}" of story "${input.storyId}" does not exist`);
  }

  const toRemove = existing.filter((n) => n >= loc.step);

  // Cascade: branches that fork at a removed step go away entirely (with sub-branches).
  const storyDirAbs = storyDir(specsRoot, loc.categoryKebab, loc.nameKebab);
  const forkTargets = new Set(toRemove); // steps being removed in the current branch
  const removedBranches: string[] = [];
  const branchDirs = await walkStoryBranches(storyDirAbs);
  for (const bd of branchDirs) {
    if (bd.path === MAIN_BRANCH) continue;
    // A branch forks at the step its first step file references in forkedFrom.
    const first = await readFirstStep(join(bd.absDir, "steps"));
    const fork = first?.forkedFrom ?? null;
    if (!fork) continue;
    if (fork.branch === loc.branch && forkTargets.has(fork.step)) {
      removedBranches.push(bd.path);
      await rm(bd.absDir, { recursive: true, force: true });
    }
  }

  // Also drop sub-branches of deleted branches (their folders are nested inside
  // the deleted branch folder, so rm already removed them — still list them).
  const removedSet = new Set(removedBranches);
  for (const bd of branchDirs) {
    if (bd.path === MAIN_BRANCH) continue;
    if (removedSet.has(bd.path)) continue;
    if (removedBranches.some((p) => bd.path.startsWith(`${p}/`))) removedSet.add(bd.path);
  }
  const allRemovedBranches = [...removedSet];

  await Promise.all(
    toRemove.map((n) => unlink(join(stepsDir, stepFileName(n))).catch(() => undefined)),
  );

  // Clean dangling fork/join/branchStart refs across the whole story.
  const scrubbedRefs = await scrubStoryRefs(storyDirAbs);

  return {
    storyId: String(input.storyId),
    branch: loc.branch,
    removedFrom: loc.step,
    removedSteps: toRemove,
    removedBranches: allRemovedBranches,
    scrubbedRefs,
  };
}

/** Reads the lowest-numbered step file of a branch steps dir, or null if empty. */
async function readFirstStep(stepsDir: string): Promise<{ forkedFrom: { branch: string; step: number } | null } | null> {
  let names: string[];
  try {
    names = (await readdir(stepsDir)).filter((n) => STEP_FILE_RE.test(n)).sort((a, b) => a.localeCompare(b));
  } catch {
    return null;
  }
  const first = names[0];
  if (!first) return null;
  const data = await readStepFile(join(stepsDir, first));
  return data ? { forkedFrom: data.forkedFrom } : null;
}

