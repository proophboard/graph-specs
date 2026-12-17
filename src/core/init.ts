import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CONFIG_FILE, DEFAULT_CONFIG, resolveSpecsRoot } from "./config.js";

export const SPEC_SUBDIRS = ["artifacts", "stories", "types"];

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes pb.graph-specs.json and creates the specs dir with its sub directories.
 * Refuses to overwrite an existing config. Returns the created specs root.
 */
export async function initSpecs(dir: string): Promise<string> {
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
  await writeFile(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n");
  return specsRoot;
}
