import type { StoryStepRef } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { readStepFile, writeStepFile } from "./story-helpers.js";
import { parseStepLocation, stepPathFor, assertStoryBranchExists } from "./story-paths.js";

export interface JoinBranchInput {
  storyId?: unknown;
  /** Branch path of the join target step (the step the source joins into). */
  branch?: unknown;
  /** Step index within `branch` the source joins into. */
  step?: unknown;
  /** Branch path of the source step that joins into the target. */
  fromBranch?: unknown;
  /** Step index within `fromBranch` whose step joins into the target. */
  fromStep?: unknown;
}

export interface JoinBranchResult {
  storyId: string;
  /** The join target step ref. */
  target: StoryStepRef;
  /** The source step ref that now joins into the target. */
  source: StoryStepRef;
}

function sameRef(a: { branch: string; step: number }, b: { branch: string; step: number }): boolean {
  return a.branch === b.branch && a.step === b.step;
}

/**
 * Command: Join Branch.
 * Records a join edge from a source step (of another branch or the main path)
 * into a target step: the source step's frontmatter gains `joinsInto`, the
 * target step's frontmatter gains the source in `joinedBy`.
 */
export async function joinBranch(specsRoot: string, input: JoinBranchInput): Promise<JoinBranchResult> {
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

  if (sameRef(target, source)) {
    throw new CommandError("validation", "a step cannot join into itself");
  }

  const sourceRef = { branch: source.branch, step: source.step };
  if (targetFile.joinedBy.some((r) => sameRef(r, sourceRef))) {
    throw new CommandError("conflict", `Step ${source.step} of branch "${source.branch || "main"}" already joins into this step`);
  }
  if (sourceFile.joinsInto) {
    throw new CommandError(
      "conflict",
      `Step ${source.step} of branch "${source.branch || "main"}" already joins into branch "${sourceFile.joinsInto.branch || "main"}" step ${sourceFile.joinsInto.step}`,
    );
  }

  await writeStepFile(targetPath, {
    ...targetFile,
    joinedBy: [...targetFile.joinedBy, sourceRef],
  });
  await writeStepFile(sourcePath, {
    ...sourceFile,
    joinsInto: { branch: target.branch, step: target.step },
  });

  return {
    storyId: String(input.storyId),
    target: { branch: target.branch, step: target.step },
    source: sourceRef,
  };
}
