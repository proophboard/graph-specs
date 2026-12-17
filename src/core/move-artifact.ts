import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { MoveArtifactResult } from "../shared/types.js";
import { artifactFileName, artifactSlug, findType } from "./add-artifact.js";
import { CommandError } from "./errors.js";
import { executePlan, latestVersion, planMoves, scanArtifacts } from "./file-plan.js";
import { parseBoolean } from "./list-artifacts.js";
import { exclusive } from "./lock.js";
import { splitFrontmatter } from "./markdown.js";

interface MoveRequest {
  slug: unknown;
  newName?: string;
  newType?: string;
  dryRun: unknown;
}

/**
 * Moves an artifact to a new slug (new name and/or new type) and rewrites every link to it.
 * See `planMoves` in file-plan.ts for what exactly is changed and `executePlan` for how it is written.
 */
export function moveArtifact(specsRoot: string, request: MoveRequest): Promise<MoveArtifactResult> {
  return exclusive(() => doMove(specsRoot, request));
}

async function doMove(specsRoot: string, request: MoveRequest): Promise<MoveArtifactResult> {
  const { slug: oldSlug } = request;
  if (typeof oldSlug !== "string" || oldSlug === "") throw new CommandError("validation", "slug is required");
  const dryRun = parseBoolean(request.dryRun, "dryRun");

  const scan = await scanArtifacts(specsRoot);
  const latest = latestVersion(scan, oldSlug);
  if (latest === undefined) throw new CommandError("not-found", `No artifact with slug "${oldSlug}"`);

  const current = splitFrontmatter(
    await readFile(join(specsRoot, "artifacts", artifactFileName(oldSlug, latest)), "utf8"),
  ).data;
  const oldName = typeof current.name === "string" ? current.name : oldSlug;
  const oldType = typeof current.type === "string" ? current.type : "";
  if (oldType === "") throw new CommandError("validation", `Artifact "${oldSlug}" has no type in its frontmatter`);

  const newName = (request.newName ?? oldName).trim();
  let newType = oldType;
  if (request.newType !== undefined) {
    const type = await findType(specsRoot, request.newType);
    if (!type) throw new CommandError("validation", `Artifact type "${request.newType}" does not exist`);
    newType = type.name;
  }
  if (newName === oldName && newType === oldType) {
    throw new CommandError("validation", "Nothing to change: the name and type are the same as before");
  }
  const newSlug = artifactSlug(newType, newName);

  const plan = await planMoves(specsRoot, [{ oldSlug, newSlug, oldName, newName, newType }], scan);
  const result: MoveArtifactResult = {
    oldSlug,
    newSlug,
    name: newName,
    type: newType,
    renamedFiles: plan.renamedFiles,
    updatedFiles: plan.updatedFiles.sort(),
    dryRun,
  };
  if (!dryRun) await executePlan(specsRoot, plan);
  return result;
}
