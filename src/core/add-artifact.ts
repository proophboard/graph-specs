import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactMeta, ArtifactType } from "../shared/types.js";
import { toKebabCase } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";
import { readTemplate } from "./get-artifact-type-template.js";
import { exclusive } from "./lock.js";

export interface AddArtifactInput {
  name?: unknown;
  /** Name of an existing artifact type. */
  type?: unknown;
  /** Markdown body (the spec). Optional. */
  content?: unknown;
  /**
   * Version label to use in the file path, e.g. "v2". When omitted, defaults to "v1".
   * Comes from `currentVersion` in pb.gdd.json.
   */
  currentVersion?: string;
}

/** `<type-kebab>-<name-kebab>`, e.g. type "Entity" + name "Order Item" -> "entity-order-item" */
export function artifactSlug(typeName: string, artifactName: string): string {
  return `${toKebabCase(typeName)}-${toKebabCase(artifactName)}`;
}

/** `<slug>.v<version>.md` — version may be a number (e.g. 1) or a version label string (e.g. "v2"). */
export function artifactFileName(slug: string, version: number | string): string {
  return typeof version === "number" ? `${slug}.v${version}.md` : `${slug}.${version}.md`;
}

/**
 * Relative path from the specs root to the type subfolder: `artifacts/<type-kebab>`.
 * Pass the kebab-case type name (e.g. `toKebabCase(type.name)`).
 */
export function artifactDir(typeKebab: string): string {
  return `artifacts/${typeKebab}`;
}

/**
 * Relative path from the specs root to a versioned artifact file:
 * `artifacts/<type-kebab>/<slug>.v<version>.md`.
 */
export function artifactPath(typeKebab: string, slug: string, version: number | string): string {
  return `${artifactDir(typeKebab)}/${artifactFileName(slug, version)}`;
}

/** Body after the frontmatter: empty, or a blank line + content with trailing whitespace trimmed. */
export function renderBody(content: string): string {
  return content === "" ? "" : "\n" + content.replace(/\s+$/, "") + "\n";
}

/** Serializes frontmatter. Strings are JSON-quoted, which is valid YAML and safe for any characters. */
export function renderArtifact(meta: Omit<ArtifactMeta, "slug">, content: string): string {
  return (
    "---\n" +
    `name: ${JSON.stringify(meta.name)}\n` +
    `type: ${JSON.stringify(meta.type)}\n` +
    `version: ${meta.version}\n` +
    "---\n" +
    renderBody(content)
  );
}

/** Finds a type by name (compared as kebab-case, like the type file name). Returns null if missing. */
export async function findType(specsRoot: string, typeName: string): Promise<ArtifactType | null> {
  try {
    const text = await readFile(join(specsRoot, "types", `${toKebabCase(typeName)}.json`), "utf8");
    return JSON.parse(text) as ArtifactType;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function slugExists(specsRoot: string, slug: string): Promise<boolean> {
  const artifactsDir = join(specsRoot, "artifacts");
  const versioned = new RegExp(`^${slug}\\.v\\d+\\.md$`);

  const checkDir = async (dir: string): Promise<boolean> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw err;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (await checkDir(join(dir, entry.name))) return true;
      } else if (versioned.test(entry.name)) {
        return true;
      }
    }
    return false;
  };
  return checkDir(artifactsDir);
}

/**
 * Command: Add Artifact.
 * Writes `<specsRoot>/artifacts/<type-kebab>/<slug>.<currentVersion>.md` with frontmatter (name, type, version)
 * and the content. The slug is `<type-kebab>-<name-kebab>`. The version label defaults to "v1" and can be
 * overridden via `currentVersion` (from pb.gdd.json). Rejects if the artifact type does not exist or
 * an artifact with the same slug already exists (in any version).
 */
export function addArtifact(
  specsRoot: string,
  input: AddArtifactInput,
): Promise<ArtifactMeta & { file: string }> {
  return exclusive(async () => {
    const { name, type: typeInput, content = "", currentVersion = "v1" } = input;
    if (typeof name !== "string" || toKebabCase(name) === "") {
      throw new CommandError("validation", "name is required and must contain letters or digits");
    }
    if (typeof typeInput !== "string" || toKebabCase(typeInput) === "") {
      throw new CommandError("validation", "type is required");
    }
    if (typeof content !== "string") {
      throw new CommandError("validation", "content must be a string");
    }

    const type = await findType(specsRoot, typeInput);
    if (!type) {
      throw new CommandError("validation", `Artifact type "${typeInput}" does not exist`);
    }

    // Auto-apply template: if the type has a template and no content was
    // explicitly provided, seed the new artifact with the template markdown.
    const typeKey = toKebabCase(type.name);
    const effectiveContent =
      typeof content === "string" && content !== ""
        ? content
        : (await readTemplate(specsRoot, typeKey)) ?? "";

    const slug = artifactSlug(type.name, name);
    // Extract the numeric version from the label (e.g. "v2" → 2) for the frontmatter field.
    const versionNum = Number(currentVersion.slice(1));
    const file = artifactPath(typeKey, slug, currentVersion);
    const dir = join(specsRoot, artifactDir(typeKey));
    const conflict = () =>
      new CommandError("conflict", `An artifact named "${name.trim()}" already exists (slug "${slug}")`);

    if (await slugExists(specsRoot, slug)) throw conflict();
    await mkdir(dir, { recursive: true });
    const path = join(specsRoot, file);
    const tmp = `${path}.tmp`;
    try {
      // "wx": never overwrite, even if a concurrent call created the file after the check above.
      await writeFile(tmp, renderArtifact({ name: name.trim(), type: type.name, version: versionNum }, effectiveContent), {
        flag: "wx",
      });
      await rename(tmp, path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") throw conflict();
      throw err;
    }
    return { name: name.trim(), slug, type: type.name, version: versionNum, file };
  });
}
