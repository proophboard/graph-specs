/**
 * Shared helpers for story core functions.
 * Kept separate to avoid circular imports between story-index and the command modules.
 *
 * Story layout on disk:
 *
 *   stories/<category-kebab>/<story-name-kebab>/
 *     index.md                     story frontmatter (name) + description
 *     steps/001.md …               steps of the implicit main path
 *     branches/<branch-kebab>/
 *       index.md                   branch frontmatter (name) + description
 *       steps/001.md …             steps of this branch (numbered from 001)
 *       branches/<sub-branch>/…    sub-branches fork off branch steps
 *
 * A branch is identified by its path: branch folder names joined with "/",
 * e.g. "payments/gold-checkout". The main path is the branch with path "".
 * Step files reference each other through frontmatter keys:
 *   forkedFrom:  {"branch":"","step":3}        on a branch's first step — where it forks off
 *   branchStarts: ["gold-checkout", …]         on the fork step — branches starting here
 *   joinsInto:   {"branch":"","step":5}         on a source step — where this branch joins in
 *   joinedBy:    [{"branch":"gold-checkout","step":2}, …] on the join target step
 */

import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { splitFrontmatter } from "./markdown.js";
import { renderBody } from "./add-artifact.js";
import type { StoryStepRef } from "../shared/types.js";

/** `001.md` – `999.md` */
export const STEP_FILE_RE = /^(\d{3})\.md$/;

/** Valid branch folder name segment (kebab-case). */
export const BRANCH_SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The implicit main path. Also used in step references (branch: ""). */
export const MAIN_BRANCH = "";

/** Formats a 1-based step index as the zero-padded filename, e.g. 1 → "001.md". */
export function stepFileName(index: number): string {
  return `${String(index).padStart(3, "0")}.md`;
}

/** Parses the 1-based step index from a step filename. Returns 0 if invalid. */
export function stepIndexFromFile(name: string): number {
  const m = STEP_FILE_RE.exec(name);
  return m ? Number(m[1]) : 0;
}

/** Builds a story id from its two folder-name parts. */
export function storyIdFromParts(categoryKebab: string, nameKebab: string): string {
  return `${categoryKebab}/${nameKebab}`;
}

/** Splits a story id back into [categoryKebab, nameKebab]. */
export function splitStoryId(id: string): [string, string] {
  const slash = id.indexOf("/");
  if (slash < 0) return [id, ""];
  return [id.slice(0, slash), id.slice(slash + 1)];
}

/** Converts a kebab-case folder name to a display label: "checkout-flow" → "Checkout Flow". */
export function storyDisplayCategory(kebab: string): string {
  return kebab
    .split("-")
    .map((word) => (word ? word[0]!.toUpperCase() + word.slice(1) : ""))
    .join(" ");
}

/** Converts a kebab-case branch segment to a display label: "gold-checkout" → "Gold Checkout". */
export function branchDisplayName(kebab: string): string {
  return storyDisplayCategory(kebab);
}

/** Absolute path to a story's root folder. */
export function storyDir(specsRoot: string, categoryKebab: string, nameKebab: string): string {
  return join(specsRoot, "stories", categoryKebab, nameKebab);
}

/** Absolute path to a story's index.md. */
export function storyIndexPath(specsRoot: string, categoryKebab: string, nameKebab: string): string {
  return join(storyDir(specsRoot, categoryKebab, nameKebab), "index.md");
}

/** Absolute path to a story's steps directory. */
export function storyStepsDir(specsRoot: string, categoryKebab: string, nameKebab: string): string {
  return join(storyDir(specsRoot, categoryKebab, nameKebab), "steps");
}

/** Validates a branch path ("", "gold-checkout", "payments/gold-checkout"). Throws on bad segments. */
export function assertBranchPath(branch: string): void {
  if (branch === MAIN_BRANCH) return;
  for (const seg of branch.split("/")) {
    if (!BRANCH_SEGMENT_RE.test(seg)) {
      throw new Error(`invalid branch path segment "${seg}"`);
    }
  }
}

/** True if `branch` equals `parent` or extends it ("payments" starts with "payments"). */
export function isBranchUnder(branch: string, parent: string): boolean {
  if (parent === MAIN_BRANCH) return true;
  return branch === parent || branch.startsWith(`${parent}/`);
}

/** Folder of a branch inside a story dir (main path = the story dir itself). */
function branchFolderWithin(storyDirAbs: string, branch: string): string {
  if (branch === MAIN_BRANCH) return storyDirAbs;
  return join(storyDirAbs, ...branch.split("/").flatMap((seg) => ["branches", seg]));
}

/** Absolute path to the folder holding a branch's files (its index.md/steps/ live inside). */
export function branchDir(
  specsRoot: string,
  categoryKebab: string,
  nameKebab: string,
  branch: string,
): string {
  assertBranchPath(branch);
  return branchFolderWithin(storyDir(specsRoot, categoryKebab, nameKebab), branch);
}

/** Absolute path to a branch's index.md (the story's own index.md for the main path). */
export function branchIndexPath(
  specsRoot: string,
  categoryKebab: string,
  nameKebab: string,
  branch: string,
): string {
  return join(branchDir(specsRoot, categoryKebab, nameKebab, branch), "index.md");
}

/** Absolute path to a branch's steps directory. */
export function branchStepsDir(
  specsRoot: string,
  categoryKebab: string,
  nameKebab: string,
  branch: string,
): string {
  return join(branchDir(specsRoot, categoryKebab, nameKebab, branch), "steps");
}

/** Serializes a story or branch index.md (same frontmatter shape). */
export function renderStoryIndex(name: string, content: string): string {
  return "---\n" + `name: ${JSON.stringify(name)}\n` + "---\n" + renderBody(content);
}

/** Parsed contents of a step file: artifact reference plus optional branch/join refs. */
export interface StepFileData {
  artifactSlug: string;
  content: string;
  forkedFrom: StoryStepRef | null;
  branchStarts: string[];
  joinsInto: StoryStepRef | null;
  joinedBy: StoryStepRef[];
  isFinish: boolean;
}

/** Serializes a step file. Omitted/empty ref keys are left out of the frontmatter. */
export function renderStep(data: StepFileData): string {
  const lines = [`artifactSlug: ${JSON.stringify(data.artifactSlug)}`];
  if (data.forkedFrom) lines.push(`forkedFrom: ${JSON.stringify(data.forkedFrom)}`);
  if (data.branchStarts.length > 0) lines.push(`branchStarts: ${JSON.stringify(data.branchStarts)}`);
  if (data.joinsInto) lines.push(`joinsInto: ${JSON.stringify(data.joinsInto)}`);
  if (data.joinedBy.length > 0) lines.push(`joinedBy: ${JSON.stringify(data.joinedBy)}`);
  if (data.isFinish) lines.push(`isFinish: true`);
  return "---\n" + lines.join("\n") + "\n---\n" + renderBody(data.content);
}

/** Coerces an unknown frontmatter value into a StoryStepRef, or null. */
function parseStepRef(value: unknown): StoryStepRef | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const branch = typeof v.branch === "string" ? v.branch : null;
  const step = typeof v.step === "number" ? v.step : Number(v.step);
  if (branch === null || !Number.isInteger(step) || step < 1) return null;
  return { branch, step };
}

/** Coerces an unknown frontmatter value into a list of StoryStepRefs. */
function parseStepRefList(value: unknown): StoryStepRef[] {
  if (!Array.isArray(value)) return [];
  return value.map(parseStepRef).filter((r): r is StoryStepRef => r !== null);
}

/** Coerces an unknown frontmatter value into a list of branch path strings. */
function parseBranchList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string");
}

/** Reads a step file and returns its parsed frontmatter and body, or null if missing. */
export async function readStepFile(absPath: string): Promise<StepFileData | null> {
  let text: string;
  try {
    text = await readFile(absPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  const { data, body } = splitFrontmatter(text);
  return {
    artifactSlug: typeof data.artifactSlug === "string" ? data.artifactSlug : "",
    content: body,
    forkedFrom: parseStepRef(data.forkedFrom),
    branchStarts: parseBranchList(data.branchStarts),
    joinsInto: parseStepRef(data.joinsInto),
    joinedBy: parseStepRefList(data.joinedBy),
    isFinish: data.isFinish === true,
  };
}

/** Writes a step file (creates or overwrites). */
export async function writeStepFile(absPath: string, data: StepFileData): Promise<void> {
  await writeFile(absPath, renderStep(data), "utf8");
}


// ── Story tree walking + reference scrubbing ─────────────────────────────────

/** A branch folder inside a story, main path included (path ""). */
export interface StoryBranchDir {
  /** Branch path; "" is the main path. */
  path: string;
  /** Absolute folder path. */
  absDir: string;
}

/**
 * Lists every branch folder of a story, main path first, then branches in
 * depth-first path order (including sub-branches of branches).
 */
export async function walkStoryBranches(storyDirAbs: string): Promise<StoryBranchDir[]> {
  const out: StoryBranchDir[] = [{ path: MAIN_BRANCH, absDir: storyDirAbs }];
  const collect = async (parentPath: string, branchesDir: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(branchesDir, { withFileTypes: true });
    } catch {
      return; // no branches folder here
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const path = parentPath ? `${parentPath}/${e.name}` : e.name;
      const absDir = join(branchesDir, e.name);
      out.push({ path, absDir });
      await collect(path, join(absDir, "branches"));
    }
  };
  await collect(MAIN_BRANCH, join(storyDirAbs, "branches"));
  return out;
}

/**
 * Removes dangling branch/join references from every step file of a story.
 * A reference dangles when the referenced branch folder or step file no longer
 * exists. Called after step/branch deletions so the remaining files stay consistent.
 * Returns the rewritten step file paths (relative branch path + index).
 */
export async function scrubStoryRefs(storyDirAbs: string): Promise<{ branch: string; step: number }[]> {
  const branches = await walkStoryBranches(storyDirAbs);

  const existingBranches = new Set(branches.map((b) => b.path));
  const existingSteps = new Set<string>(); // `${branch}\u0000${index}`
  const stepDirs = new Map<string, string[]>(); // branch path → step file names
  for (const b of branches) {
    let names: string[] = [];
    try {
      names = (await readdir(join(b.absDir, "steps"))).filter((n) => STEP_FILE_RE.test(n));
    } catch {
      names = [];
    }
    names.sort((a, c) => a.localeCompare(c));
    stepDirs.set(b.path, names);
    for (const n of names) existingSteps.add(`${b.path}\u0000${stepIndexFromFile(n)}`);
  }

  const rewritten: { branch: string; step: number }[] = [];
  for (const b of branches) {
    for (const name of stepDirs.get(b.path) ?? []) {
      const absPath = join(b.absDir, "steps", name);
      const data = await readStepFile(absPath);
      if (!data) continue;
      const stepExists = (ref: StoryStepRef) => existingSteps.has(`${ref.branch}\u0000${ref.step}`);
      const branchExists = (p: string) => existingBranches.has(p);

      const branchStarts = data.branchStarts.filter(branchExists);
      const joinedBy = data.joinedBy.filter(stepExists);
      const forkedFrom = data.forkedFrom && stepExists(data.forkedFrom) ? data.forkedFrom : null;
      const joinsInto = data.joinsInto && stepExists(data.joinsInto) ? data.joinsInto : null;
      if (
        branchStarts.length !== data.branchStarts.length ||
        joinedBy.length !== data.joinedBy.length ||
        forkedFrom !== data.forkedFrom ||
        joinsInto !== data.joinsInto
      ) {
        await writeStepFile(absPath, {
          artifactSlug: data.artifactSlug,
          content: data.content,
          forkedFrom,
          branchStarts,
          joinsInto,
          joinedBy,
          isFinish: data.isFinish,
        });
        rewritten.push({ branch: b.path, step: stepIndexFromFile(name) });
      }
    }
  }
  return rewritten;
}
