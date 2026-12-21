import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { StoryDetail, StoryStep, StorySummary } from "../shared/types.js";
import { splitFrontmatter } from "./markdown.js";
import { storyIdFromParts, storyDisplayCategory, stepIndexFromFile, STEP_FILE_RE } from "./story-helpers.js";

export interface StoryIndexEntry {
  id: string;
  name: string;
  category: string;
  categoryKebab: string;
  nameKebab: string;
  /** Path of index.md relative to specsRoot, e.g. "stories/checkout/place-order/index.md" */
  indexFile: string;
  mtimeMs: number;
  size: number;
  ino: number;
}

const BATCH = 32;

/**
 * In-memory index of all stories. Each `refresh()` validates cached entries
 * by mtime/size/inode, same approach as ArtifactIndex.
 */
export class StoryIndex {
  private entries = new Map<string, StoryIndexEntry>();
  private sorted: StoryIndexEntry[] = [];
  private chain: Promise<unknown> = Promise.resolve();
  private refreshedAt = -Infinity;

  constructor(
    readonly specsRoot: string,
    private readonly maxAgeMs = 0,
  ) {}

  refresh(): Promise<void> {
    const run = this.chain.then(async () => {
      if (this.maxAgeMs > 0 && Date.now() - this.refreshedAt < this.maxAgeMs) return;
      await this.doRefresh();
      this.refreshedAt = Date.now();
    });
    this.chain = run.catch(() => undefined);
    return run;
  }

  all(): readonly StoryIndexEntry[] {
    return this.sorted;
  }

  get(id: string): StoryIndexEntry | undefined {
    return this.entries.get(id);
  }

  private async doRefresh(): Promise<void> {
    const storiesDir = join(this.specsRoot, "stories");
    const candidates: { id: string; categoryKebab: string; nameKebab: string; indexFile: string; absPath: string }[] = [];

    // Walk stories/<category>/<name>/index.md
    let categoryEntries;
    try {
      categoryEntries = await readdir(storiesDir, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        this.entries = new Map();
        this.sorted = [];
        return;
      }
      throw err;
    }

    for (const catEntry of categoryEntries) {
      if (!catEntry.isDirectory()) continue;
      const catDir = join(storiesDir, catEntry.name);
      let storyEntries;
      try {
        storyEntries = await readdir(catDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const storyEntry of storyEntries) {
        if (!storyEntry.isDirectory()) continue;
        const indexPath = join(catDir, storyEntry.name, "index.md");
        const relFile = `stories/${catEntry.name}/${storyEntry.name}/index.md`;
        const id = storyIdFromParts(catEntry.name, storyEntry.name);
        candidates.push({ id, categoryKebab: catEntry.name, nameKebab: storyEntry.name, indexFile: relFile, absPath: indexPath });
      }
    }

    const next = new Map<string, StoryIndexEntry>();
    const toLoad: typeof candidates = [];

    for (const c of candidates) {
      let s;
      try {
        s = await stat(c.absPath);
      } catch {
        continue;
      }
      const cached = this.entries.get(c.id);
      if (cached && cached.mtimeMs === s.mtimeMs && cached.size === s.size && cached.ino === s.ino) {
        next.set(c.id, cached);
      } else {
        toLoad.push(c);
      }
    }

    for (let i = 0; i < toLoad.length; i += BATCH) {
      await Promise.all(
        toLoad.slice(i, i + BATCH).map(async (item) => {
          let s;
          try {
            s = await stat(item.absPath);
          } catch {
            return;
          }
          try {
            const text = await readFile(item.absPath, "utf8");
            const { data } = splitFrontmatter(text);
            const name = typeof data.name === "string" ? data.name : item.nameKebab;
            next.set(item.id, {
              id: item.id,
              name,
              category: storyDisplayCategory(item.categoryKebab),
              categoryKebab: item.categoryKebab,
              nameKebab: item.nameKebab,
              indexFile: item.indexFile,
              mtimeMs: s.mtimeMs,
              size: s.size,
              ino: s.ino,
            });
          } catch {
            /* vanished between stat and read */
          }
        }),
      );
    }

    this.entries = next;
    this.sorted = [...next.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Reads and returns the full story detail including steps. */
  async readDetail(entry: StoryIndexEntry): Promise<StoryDetail> {
    const indexAbs = join(this.specsRoot, entry.indexFile);
    const text = await readFile(indexAbs, "utf8");
    const { body } = splitFrontmatter(text);

    const stepsDir = join(this.specsRoot, "stories", entry.categoryKebab, entry.nameKebab, "steps");
    const steps = await readSteps(stepsDir);

    return {
      id: entry.id,
      name: entry.name,
      category: entry.category,
      content: body,
      steps,
    };
  }
}

/** Reads all step files from a steps directory, sorted by index. Returns [] if dir missing. */
export async function readSteps(stepsDir: string): Promise<StoryStep[]> {
  let entries;
  try {
    entries = await readdir(stepsDir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }

  const stepFiles = entries
    .filter((e) => e.isFile() && STEP_FILE_RE.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  const steps: StoryStep[] = [];
  for (const f of stepFiles) {
    try {
      const text = await readFile(join(stepsDir, f.name), "utf8");
      const { data, body } = splitFrontmatter(text);
      const artifactSlug = typeof data.artifactSlug === "string" ? data.artifactSlug : "";
      const index = stepIndexFromFile(f.name);
      if (artifactSlug && index > 0) {
        steps.push({ index, artifactSlug, content: body });
      }
    } catch {
      /* skip unreadable step */
    }
  }
  return steps;
}
