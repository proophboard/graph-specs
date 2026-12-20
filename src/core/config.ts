import { readFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

export const CONFIG_FILE = "pb.graph-specs.json";

export interface GraphSpecsConfig {
  /** Directory containing the specs, relative to the config file. */
  specsRoot: string;
  /**
   * Version label written into every new artifact file path, e.g. "v2".
   * When omitted, defaults to "v1". Bump this to start writing all new artifacts
   * (and re-saves of changed artifacts) to a new versioned file, leaving the
   * previous version files intact as history.
   */
  currentVersion?: string;
}

export const DEFAULT_CONFIG: GraphSpecsConfig = { specsRoot: "specs/" };

/** Default version label used when currentVersion is not configured. */
export const DEFAULT_VERSION = "v1";

/** Parses and validates config file content. Throws a user-readable error. */
export function parseConfig(text: string): GraphSpecsConfig {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${CONFIG_FILE} is not valid JSON`);
  }
  const record = data as Record<string, unknown> | null;
  const specsRoot = record?.specsRoot;
  if (typeof specsRoot !== "string" || specsRoot.trim() === "") {
    throw new Error(`${CONFIG_FILE}: "specsRoot" must be a non-empty string`);
  }
  const currentVersion = record?.currentVersion;
  if (currentVersion !== undefined) {
    if (typeof currentVersion !== "string" || !/^v\d+$/.test(currentVersion)) {
      throw new Error(`${CONFIG_FILE}: "currentVersion" must be a string matching v<number>, e.g. "v1" or "v2"`);
    }
  }
  return currentVersion !== undefined ? { specsRoot, currentVersion } : { specsRoot };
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
