import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { TagConfig, TagConfigList } from "../shared/types.js";

/** Query: List Tag Configs. Reads all `.json` files from `<specsRoot>/tags/`. */
export async function listTags(specsRoot: string): Promise<TagConfigList> {
  const tagsDir = join(specsRoot, "tags");
  let files: string[];
  try {
    files = await readdir(tagsDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { items: [] };
    throw err;
  }
  const items: (TagConfig & { file: string })[] = [];
  for (const file of files.sort()) {
    if (!file.endsWith(".json")) continue;
    try {
      const raw = await readFile(join(tagsDir, file), "utf8");
      const data = JSON.parse(raw) as TagConfig;
      items.push({ ...data, file });
    } catch {
      /* skip unreadable or malformed files */
    }
  }
  return { items };
}
