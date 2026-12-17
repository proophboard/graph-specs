import { watch } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { resolve, relative, sep, posix } from "node:path";
import type { SpecDocument, SpecSummary } from "../shared/types.js";

const IGNORED_DIRS = new Set(["node_modules", ".git", "dist"]);

/** Recursively lists all markdown files below `root`. */
export async function listSpecs(root: string): Promise<SpecSummary[]> {
  const result: SpecSummary[] = [];
  async function walk(dir: string): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
          await walk(resolve(dir, entry.name));
        }
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        const rel = relative(root, resolve(dir, entry.name));
        result.push({ path: rel.split(sep).join(posix.sep) });
      }
    }
  }
  await walk(resolve(root));
  return result.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Resolves a request path to an absolute file path inside `root`.
 * Returns null if the path escapes the root or is not a markdown file.
 */
export function resolveSpecPath(root: string, requested: string): string | null {
  if (!requested.endsWith(".md") || requested.includes("\0")) return null;
  const absRoot = resolve(root);
  const abs = resolve(absRoot, requested);
  const rel = relative(absRoot, abs);
  if (rel === "" || rel.startsWith("..") || resolve(rel) === rel) return null;
  return abs;
}

export async function readSpec(root: string, requested: string): Promise<SpecDocument | null> {
  const abs = resolveSpecPath(root, requested);
  if (!abs) return null;
  try {
    return { path: requested, content: await readFile(abs, "utf8") };
  } catch {
    return null;
  }
}

/**
 * Watches `root` for markdown file changes and calls `onChange` with the
 * spec path (relative, forward slashes). Returns a function that stops watching.
 * Recursive watching requires Node >= 20.
 */
export function watchSpecs(root: string, onChange: (path: string) => void): () => void {
  const watcher = watch(root, { recursive: true }, (_event, filename) => {
    const name = filename?.toString();
    if (name && name.endsWith(".md")) onChange(name.split(sep).join(posix.sep));
  });
  return () => watcher.close();
}
