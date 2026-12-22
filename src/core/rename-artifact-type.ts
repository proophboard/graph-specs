import { readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactType, RenameArtifactTypeResult } from "../shared/types.js";
import { artifactSlug } from "./add-artifact.js";
import { toKebabCase } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";
import { executePlan, latestVersion, planMoves, scanArtifacts, type Move } from "./file-plan.js";
import { parseBoolean } from "./list-artifacts.js";
import { exclusive } from "./lock.js";
import { splitFrontmatter } from "./markdown.js";

export interface RenameArtifactTypeInput {
  /** Current name of the type (matched via its kebab-case file name). */
  name?: unknown;
  /** New name of the type. Its kebab-case form is the new file name and the prefix of artifact slugs. */
  newName?: unknown;
  /** Only compute and return the changes, write nothing. */
  dryRun?: unknown;
}

const FIELDS = new Set(["name", "newName", "dryRun"]);

/**
 * Command: Rename Artifact Type.
 * Renames the type and, because slugs are `<type>-<name>`, the slug of every artifact of that type. Uses the same
 * engine as Rename Artifact (`planMoves`): all versions of the affected artifacts are renamed and get the new `type`
 * in their frontmatter, and links to the old slugs are rewritten in all markdown files, in one pass. Link text is
 * not touched, because artifact names do not change.
 *
 * - Types whose name only differs in capitalization or spelling keep the file name and the slugs; only the stored
 *   name changes (and `type` in the frontmatter of the artifacts).
 * - Fails with `conflict` if the new type exists, or if a new slug is already taken (nothing is written).
 * - Not a transaction. Planning happens in memory, then the type file is written, the artifacts are moved, and the
 *   old type file is removed last. Git is the recovery path for a crash in the middle.
 */
export function renameArtifactType(specsRoot: string, input: RenameArtifactTypeInput): Promise<RenameArtifactTypeResult> {
  return exclusive(async () => {
    const unknown = Object.keys(input).filter((k) => !FIELDS.has(k));
    if (unknown.length > 0) {
      throw new CommandError("validation", `Unsupported field(s): ${unknown.join(", ")} (accepts name, newName, dryRun)`);
    }
    if (typeof input.name !== "string" || toKebabCase(input.name) === "") {
      throw new CommandError("validation", "name is required");
    }
    if (typeof input.newName !== "string" || toKebabCase(input.newName) === "") {
      throw new CommandError("validation", "newName is required and must contain letters or digits");
    }
    const dryRun = parseBoolean(input.dryRun, "dryRun");
    const newName = input.newName.trim();

    const oldKey = toKebabCase(input.name);
    const newKey = toKebabCase(newName);
    const oldTypePath = join(specsRoot, "types", `${oldKey}.json`);
    let type: ArtifactType;
    try {
      type = JSON.parse(await readFile(oldTypePath, "utf8")) as ArtifactType;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new CommandError("not-found", `No artifact type named "${input.name}" (types/${oldKey}.json)`);
      }
      throw err;
    }
    if (newName === type.name) {
      throw new CommandError("validation", "Nothing to change: the name is the same as before");
    }

    // Artifacts of this type (any version; the slug of an artifact starts with the type key).
    const scan = await scanArtifacts(specsRoot);
    const moves: Move[] = [];
    for (const slug of [...scan.versions.keys()].sort()) {
      const latest = latestVersion(scan, slug)!;
      const latestPath = scan.paths.get(`${slug}\0${latest}`)!;
      const { data } = splitFrontmatter(await readFile(join(specsRoot, latestPath), "utf8"));
      if (typeof data.type !== "string" || toKebabCase(data.type) !== oldKey) continue;
      const name = typeof data.name === "string" ? data.name : slug;
      moves.push({ oldSlug: slug, newSlug: artifactSlug(newName, name), oldName: name, newName: name, newType: newName });
    }

    const plan = await planMoves(specsRoot, moves, scan);
    const newTypePath = join(specsRoot, "types", `${newKey}.json`);
    const fileChanged = newKey !== oldKey;
    const result: RenameArtifactTypeResult = {
      oldType: oldKey,
      newType: newKey,
      name: newName,
      typeFile: { from: `types/${oldKey}.json`, to: `types/${newKey}.json` },
      movedArtifacts: moves.filter((m) => m.oldSlug !== m.newSlug).map((m) => ({ oldSlug: m.oldSlug, newSlug: m.newSlug })),
      renamedFiles: plan.renamedFiles,
      updatedFiles: plan.updatedFiles.sort(),
      dryRun,
    };

    // Same type name spelled differently never changes slugs, so a type with that key may only be itself.
    if (fileChanged) {
      try {
        await readFile(newTypePath);
        throw new CommandError("conflict", `An artifact type named "${newName}" already exists (types/${newKey}.json)`);
      } catch (err) {
        if (err instanceof CommandError) throw err;
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }
    if (dryRun) return result;

    const renamedType: ArtifactType = { ...type, name: newName };
    const json = JSON.stringify(renamedType, null, 2) + "\n";
    if (fileChanged) {
      await writeFile(newTypePath, json, { flag: "wx" }).catch((err: NodeJS.ErrnoException) => {
        if (err.code === "EEXIST") throw new CommandError("conflict", `An artifact type named "${newName}" already exists`);
        throw err;
      });
    }
    try {
      await executePlan(specsRoot, plan);
    } catch (err) {
      if (fileChanged) await unlink(newTypePath).catch(() => undefined); // undo: nothing refers to it yet
      throw err;
    }
    if (fileChanged) await unlink(oldTypePath);
    else await writeFile(oldTypePath, json);
    return result;
  });
}
