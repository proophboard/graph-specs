import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactType, ArtifactTypeList } from "../shared/types.js";

/**
 * Query: List Artifact Types.
 * All types in `<specsRoot>/types`, sorted by name. `file` is the file name, i.e. the kebab-case name + `.json`.
 * Files that are not valid type JSON are skipped, so one broken file does not hide the other types.
 */
export async function listArtifactTypes(specsRoot: string): Promise<ArtifactTypeList> {
  const dir = join(specsRoot, "types");
  let files: string[] = [];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith(".json"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const items: ArtifactTypeList["items"] = [];
  await Promise.all(
    files.map(async (file) => {
      try {
        const type = JSON.parse(await readFile(join(dir, file), "utf8")) as Partial<ArtifactType>;
        if (typeof type.name === "string" && typeof type.color === "string" && typeof type.icon === "string") {
          const item: ArtifactTypeList["items"][number] = { name: type.name, color: type.color, icon: type.icon, file };
          if (typeof type.category === "string" && type.category.trim() !== "") item.category = type.category.trim();
          items.push(item);
        }
      } catch {
        /* skip unreadable or invalid file */
      }
    }),
  );
  items.sort((a, b) => a.name.localeCompare(b.name) || a.file.localeCompare(b.file));
  return { items };
}
