import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StorySummary } from "../shared/types.js";
import { CommandError } from "./errors.js";
import { splitFrontmatter } from "./markdown.js";
import { renderBody } from "./add-artifact.js";
import { splitStoryId, storyDisplayCategory, storyIndexPath } from "./story-helpers.js";
import { countStepsInDir } from "./story-index.js";

export interface ChangeStoryDescriptionInput {
  id?: unknown;
  content?: unknown;
}

/**
 * Command: Change Story Description.
 * Rewrites the markdown body of `stories/<id>/index.md`, preserving frontmatter.
 */
export async function changeStoryDescription(
  specsRoot: string,
  input: ChangeStoryDescriptionInput,
): Promise<StorySummary> {
  const { id, content } = input;
  if (typeof id !== "string" || !id.includes("/")) {
    throw new CommandError("validation", "id must be a valid story id (<category>/<name>)");
  }
  if (typeof content !== "string") {
    throw new CommandError("validation", "content must be a string");
  }

  const [categoryKebab, nameKebab] = splitStoryId(id);
  const indexPath = storyIndexPath(specsRoot, categoryKebab, nameKebab);

  let text: string;
  try {
    text = await readFile(indexPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Story "${id}" does not exist`);
    }
    throw err;
  }

  const { data, body: _body } = splitFrontmatter(text);
  const name = typeof data.name === "string" ? data.name : nameKebab;

  // Rebuild: keep the frontmatter block exactly, replace body.
  const fmEnd = text.indexOf("---", 3);
  const after = fmEnd >= 0 ? fmEnd + 3 : 0;
  const frontmatter = text.slice(0, after + 1); // includes the closing ---\n
  const newText = frontmatter + renderBody(content);
  await writeFile(indexPath, newText, "utf8");

  return { id, name, category: storyDisplayCategory(categoryKebab), stepCount: await countStepsInDir(join(specsRoot, "stories", categoryKebab, nameKebab)) };
}
