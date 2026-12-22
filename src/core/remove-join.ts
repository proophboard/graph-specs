import type { StoryStepRef } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { readStepFile, writeStepFile } from "./story-helpers.js";
import { parseStepLocation, stepPathFor, assertStoryBranchExists } from "./story-paths.js";

export interface RemoveJoinInput {
  storyId?: unknown;
  /** Branch path of the join target step. */
  branch?: unknown;
  /** Step index within `branch` that the source joined into. */
  step?: unknown;
  /** Branch path of the source step whose join should be removed. */
  fromBranch?: unknown;
  /** Step index within `fromBranch` whose join should be removed. */
  fromStep?: unknown;
}

export interface RemoveJoinResult {
  storyId: string;
  target: StoryStepRef;
  source: StoryStepRef;
}

/**
 * Command: Remove Join.
 * Drops a join edge between a source step and a target step: removes the
 * source's `joinsInto` and the source entry from the target's `joinedBy`.
 */
export async function removeJoin(specsRoot: string, input: RemoveJoinInput): Promise<RemoveJoinResult> {
  const target = parseStepLocation({ storyId: input.storyId, branch: input.branch, step: input.step });
  const source = parseStepLocation({ storyId: input.storyId, branch: input.fromBranch, step: input.fromStep });

  await assertStoryBranchExists(specsRoot, target);
  await assertStoryBranchExists(specsRoot, source);

  const targetPath = stepPathFor(specsRoot, target);
  const sourcePath = stepPathFor(specsRoot, source);

  const targetFile = await readStepFile(targetPath);
  if (!targetFile) {
    throw new CommandError("not-found", `Step ${target.step} of branch "${target.branch || "main"}" does not exist`);
  }
  const sourceFile = await readStepFile(sourcePath);
  if (!sourceFile) {
    throw new CommandError("not-found", `Step ${source.step} of branch "${source.branch || "main"}" does not exist`);
  }

  const sourceRef = { branch: source.branch, step: source.step };
  const kept = targetFile.joinedBy.filter((r) => !(r.branch === sourceRef.branch && r.step === sourceRef.step));
  if (kept.length === targetFile.joinedBy.length) {
    throw new CommandError("not-found", `No join from step ${source.step} of branch "${source.branch || "main"}" into step ${target.step} of branch "${target.branch || "main"}" exists`);
  }
  const sourceJoins = sourceFile.joinsInto;
  if (!sourceJoins || sourceJoins.branch !== target.branch || sourceJoins.step !== target.step) {
    throw new CommandError("conflict", `Step ${source.step} of branch "${source.branch || "main"}" joins into a different step; remove that join instead`);
  }

  await writeStepFile(targetPath, { ...targetFile, joinedBy: kept });
  await writeStepFile(sourcePath, { ...sourceFile, joinsInto: null });

  return {
    storyId: String(input.storyId),
    target: { branch: target.branch, step: target.step },
    source: sourceRef,
  };
}
