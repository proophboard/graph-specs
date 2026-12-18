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

export interface InitResult {
  specsRoot: string;
  /**
   * Set when AGENTS.md already existed in the project root and was not
   * overwritten. The caller should surface this message to the user.
   */
  agentsWarning?: string;
}

/**
 * Writes pb.graph-specs.json and creates the specs dir with its sub directories.
 * Refuses to overwrite an existing config. Returns the created specs root and
 * an optional warning when AGENTS.md was already present.
 */
export async function initSpecs(dir: string, options: InitOptions = {}): Promise<InitResult> {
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

  // Copy AGENTS.md to the project root so AI agents discover the CLI rules.
  const agentsDest = join(dir, "AGENTS.md");
  let agentsWarning: string | undefined;
  if (await exists(agentsDest)) {
    agentsWarning =
      "Warning: AGENTS.md already exists and was not overwritten. " +
      "Review and merge updates manually from https://github.com/proophboard/graph-specs/blob/main/AGENTS.md";
  } else {
    const agentsSrc = join(PRESET_DIR, "AGENTS.md");
    if (await exists(agentsSrc)) {
      await copyFile(agentsSrc, agentsDest);
    }
  }

  return { specsRoot, agentsWarning };
}
