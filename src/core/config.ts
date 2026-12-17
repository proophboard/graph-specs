import { readFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

export const CONFIG_FILE = "pb.graph-specs.json";

export interface GraphSpecsConfig {
  /** Directory containing the specs, relative to the config file. */
  specsRoot: string;
}

export const DEFAULT_CONFIG: GraphSpecsConfig = { specsRoot: "specs/" };

/** Parses and validates config file content. Throws a user-readable error. */
export function parseConfig(text: string): GraphSpecsConfig {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${CONFIG_FILE} is not valid JSON`);
  }
  const specsRoot = (data as { specsRoot?: unknown } | null)?.specsRoot;
  if (typeof specsRoot !== "string" || specsRoot.trim() === "") {
    throw new Error(`${CONFIG_FILE}: "specsRoot" must be a non-empty string`);
  }
  return { specsRoot };
}

/** Reads the config from `dir`. Returns null if there is none. */
export async function loadConfig(dir: string): Promise<GraphSpecsConfig | null> {
  let text: string;
  try {
    text = await readFile(join(dir, CONFIG_FILE), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  return parseConfig(text);
}

export function resolveSpecsRoot(dir: string, config: GraphSpecsConfig): string {
  return isAbsolute(config.specsRoot) ? config.specsRoot : resolve(dir, config.specsRoot);
}
