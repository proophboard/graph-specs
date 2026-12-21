/**
 * Shared helpers for story core functions.
 * Kept separate to avoid circular imports between story-index and the command modules.
 */

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { splitFrontmatter } from "./markdown.js";
import { renderBody } from "./add-artifact.js";

/** `001.md` – `999.md` */
export const STEP_FILE_RE = /^(\d{3})\.md$/;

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

/** Serializes a story index.md. */
export function renderStoryIndex(name: string, content: string): string {
  return "---\n" + `name: ${JSON.stringify(name)}\n` + "---\n" + renderBody(content);
}

/** Serializes a step file. */
export function renderStep(artifactSlug: string, content: string): string {
  return "---\n" + `artifactSlug: ${JSON.stringify(artifactSlug)}\n` + "---\n" + renderBody(content);
}

/** Reads a step file and returns its parsed frontmatter and body. */
export async function readStepFile(
  absPath: string,
): Promise<{ artifactSlug: string; content: string } | null> {
  let text: string;
  try {
    text = await readFile(absPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  const { data, body } = splitFrontmatter(text);
  const artifactSlug = typeof data.artifactSlug === "string" ? data.artifactSlug : "";
  return { artifactSlug, content: body };
}

/** Writes a step file (creates or overwrites). */
export async function writeStepFile(absPath: string, artifactSlug: string, content: string): Promise<void> {
  await writeFile(absPath, renderStep(artifactSlug, content), "utf8");
}
