import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { CommandError } from "./errors.js";
import { validateTagName, toKebabCase } from "./add-tag.js";
import { parseBoolean } from "./list-artifacts.js";

export interface DeleteTagResult {
  name: string;
  file: string;
  /** true when the config file was actually removed. */
  deleted: boolean;
  dryRun: boolean;
}

/**
 * Command: Delete Tag Config.
 * Removes `<specsRoot>/tags/<kebab-name>.json`.
 * Unlike artifact types, tags have no blocking relationships and can always be deleted.
 */
export async function deleteTag(
  specsRoot: string,
  input: { name?: unknown; dryRun?: unknown },
): Promise<DeleteTagResult> {
  const name = validateTagName(input.name);
  const file = `${toKebabCase(name)}.json`;
  const dryRun = parseBoolean(input.dryRun, "dryRun");

  const path = join(specsRoot, "tags", file);
  if (dryRun) return { name, file, deleted: false, dryRun: true };

  try {
    await unlink(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new CommandError("not-found", `Tag config "${name}" not found (tags/${file})`);
    }
    throw err;
  }
  return { name, file, deleted: true, dryRun: false };
}
