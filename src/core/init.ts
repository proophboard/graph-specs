import { access, copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_FILE, DEFAULT_CONFIG, resolveSpecsRoot } from "./config.js";

export const SPEC_SUBDIRS = ["artifacts", "stories", "types", "tags"];

/** Absolute path to the preset/ directory shipped with the package. */
const PRESET_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "preset");

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export interface InitOptions {
  /** Copy JSON files from the package's preset/ directory. Defaults to true. */
  preset?: boolean;
}

/**
 * Writes pb.graph-specs.json and creates the specs dir with its sub directories.
 * Refuses to overwrite an existing config. Returns the created specs root.
 */
export async function initSpecs(dir: string, options: InitOptions = {}): Promise<string> {
  const { preset = true } = options;

  const configPath = join(dir, CONFIG_FILE);
  if (await exists(configPath)) throw new Error(`${CONFIG_FILE} already exists`);

  const specsRoot = resolveSpecsRoot(dir, DEFAULT_CONFIG);
  for (const sub of SPEC_SUBDIRS) {
    const subDir = join(specsRoot, sub);
    await mkdir(subDir, { recursive: true });
    // git does not track empty directories
    const keep = join(subDir, ".gitkeep");
    if (!(await exists(keep))) await writeFile(keep, "");
  }

  if (preset) {
    for (const sub of ["types", "tags"]) {
      const srcDir = join(PRESET_DIR, sub);
      const destDir = join(specsRoot, sub);
      let files: string[];
      try {
        files = await readdir(srcDir);
      } catch {
        continue; // preset subdir missing or unreadable — skip silently
      }
      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        await copyFile(join(srcDir, file), join(destDir, file));
      }
    }
  }

  await writeFile(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n");
  return specsRoot;
}
