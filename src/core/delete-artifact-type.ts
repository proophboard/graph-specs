import { readFile, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactType, DeleteArtifactTypeResult } from "../shared/types.js";
import { toKebabCase } from "./add-artifact-type.js";
import { ARTIFACT_FILE_NAME } from "./artifact-index.js";
import { CommandError } from "./errors.js";
import { parseBoolean } from "./list-artifacts.js";
import { exclusive } from "./lock.js";
import { splitFrontmatter } from "./markdown.js";

export interface DeleteArtifactTypeInput {
  /** Name of the type (matched via its kebab-case file name). */
  name?: unknown;
  /** Only check and report, delete nothing. */
  dryRun?: unknown;
}

const FIELDS = new Set(["name", "dryRun"]);
const BATCH = 64;

/**
 * Command: Delete Artifact Type.
 * Deletes the type file, but only if no artifact uses the type. Every version file of every artifact counts, so a
 * type is never removed while an older version still refers to it. Otherwise it fails with `conflict` and deletes
 * nothing: change the type of those artifacts or delete them first.
 *
 * With `dryRun: true` nothing is deleted and the result tells whether the type is deletable.
 */
export function deleteArtifactType(specsRoot: string, input: DeleteArtifactTypeInput): Promise<DeleteArtifactTypeResult> {
  return exclusive(async () => {
    const unknown = Object.keys(input).filter((k) => !FIELDS.has(k));
    if (unknown.length > 0) {
      throw new CommandError("validation", `Unsupported field(s): ${unknown.join(", ")} (accepts name, dryRun)`);
    }
    if (typeof input.name !== "string" || toKebabCase(input.name) === "") {
      throw new CommandError("validation", "name is required");
    }
    const dryRun = parseBoolean(input.dryRun, "dryRun");

    const key = toKebabCase(input.name);
    const typePath = join(specsRoot, "types", `${key}.json`);
    let type: ArtifactType;
    try {
      type = JSON.parse(await readFile(typePath, "utf8")) as ArtifactType;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new CommandError("not-found", `No artifact type named "${input.name}" (types/${key}.json)`);
      }
      throw err;
    }

    const users = new Set<string>();
    const checkDir = async (dir: string) => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
        throw err;
      }
      const tasks: Promise<void>[] = [];
      for (const entry of entries) {
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
          tasks.push(checkDir(fullPath));
        } else if (ARTIFACT_FILE_NAME.test(entry.name)) {
          tasks.push((async () => {
            const { data } = splitFrontmatter(await readFile(fullPath, "utf8"));
            if (typeof data.type === "string" && toKebabCase(data.type) === key) {
              users.add(ARTIFACT_FILE_NAME.exec(entry.name)![1]!);
            }
          })());
        }
      }
      await Promise.all(tasks);
    };
    await checkDir(join(specsRoot, "artifacts"));

    const artifacts = [...users].sort();
    const deletable = artifacts.length === 0;
    const result: DeleteArtifactTypeResult = {
      type: key,
      name: type.name,
      deletable,
      deleted: false,
      dryRun,
      artifacts,
    };
    if (dryRun) return result;
    if (!deletable) {
      throw new CommandError(
        "conflict",
        `Artifact type "${type.name}" is used by ${artifacts.length} artifact(s) and cannot be deleted: ${artifacts.join(", ")}`,
      );
    }
    await unlink(typePath);
    return { ...result, deleted: true };
  });
}
