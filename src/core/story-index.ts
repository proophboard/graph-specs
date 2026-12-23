import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { StoryBranch, StoryDetail, StoryStep, StorySummary } from "../shared/types.js";
import { splitFrontmatter } from "./markdown.js";
import {
  branchDisplayName,
  storyIdFromParts,
  storyDisplayCategory,
  stepIndexFromFile,
  STEP_FILE_RE,
} from "./story-helpers.js";
import type { StepFileData } from "./story-helpers.js";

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

  /** Forces the next `refresh()` to re-scan the file system. */
  clearCache(): void {
    this.refreshedAt = -Infinity;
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

  /**
   * Counts all step files across the main path and every branch.
   * Uses only `readdir` — no file content reads — so it's cheap to call from list endpoints.
   */
  async countSteps(entry: StoryIndexEntry): Promise<number> {
    const storyDir = join(this.specsRoot, "stories", entry.categoryKebab, entry.nameKebab);
    return countStepsInDir(storyDir);
  }

  /** Reads and returns the full story detail including main path and branch steps. */
  async readDetail(entry: StoryIndexEntry): Promise<StoryDetail> {
    const indexAbs = join(this.specsRoot, entry.indexFile);
    const text = await readFile(indexAbs, "utf8");
    const { body } = splitFrontmatter(text);

    const storyDir = join(this.specsRoot, "stories", entry.categoryKebab, entry.nameKebab);
    const { steps, branches } = await readStoryTree(storyDir);

    return {
      id: entry.id,
      name: entry.name,
      category: entry.category,
      stepCount: steps.length,
      content: body,
      steps,
      branches,
    };
  }
}

// ── Story tree reading (main path + branches) ────────────────────────────────

interface BranchFolder {
  path: string;
  absDir: string;
  name: string;
}

/**
 * Reads the full story tree: the main path's steps plus, recursively, every
 * branch under `branches/` (including sub-branches of branches).
 *
 * Branch folders may nest only through their own `branches/` subfolder, so the
 * recursion cannot leave the story: a branch folder holds index.md, steps/ and
 * branches/ only.
 */
export async function readStoryTree(
  storyDirAbs: string,
): Promise<{ steps: StoryStep[]; branches: StoryBranch[] }> {
  const branches: BranchFolder[] = [{ path: "", absDir: storyDirAbs, name: "" }];

  // Discover branch folders depth-first: branches/<name>/ may contain branches/<name>/branches/<sub>/…
  const collect = async (parentPath: string, branchesDir: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(branchesDir, { withFileTypes: true });
    } catch {
      return; // no branches folder
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const path = parentPath ? `${parentPath}/${e.name}` : e.name;
      const absDir = join(branchesDir, e.name);
      const name = await readBranchName(absDir);
      branches.push({ path, absDir, name });
      await collect(path, join(absDir, "branches"));
    }
  };
  await collect("", join(storyDirAbs, "branches"));

  const steps: StoryStep[] = [];
  for (const b of branches) {
    const branchSteps = await readSteps(join(b.absDir, "steps"));
    for (const s of branchSteps) {
      steps.push({ ...s, branch: b.path });
    }
  }

  return {
    steps,
    branches: branches.map((b) => ({
      path: b.path,
      // The main branch has no frontmatter of its own; reuse the story name upstream.
      name: b.path === "" ? "" : b.name || branchDisplayName(b.path.split("/").pop()!),
    })),
  };
}

/** Reads the branch display name from its index.md (defaults to the folder label). */
async function readBranchName(branchAbsDir: string): Promise<string> {
  try {
    const text = await readFile(join(branchAbsDir, "index.md"), "utf8");
    const { data } = splitFrontmatter(text);
    if (typeof data.name === "string" && data.name.trim() !== "") return data.name.trim();
  } catch {
    /* fall back to folder label */
  }
  return "";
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
        steps.push({
          index,
          artifactSlug,
          content: body,
          branch: "",
          forkedFrom: null,
          branchStarts: [],
          joinsInto: null,
          joinedBy: [],
          isFinish: false,
        });
        // Merge structured refs parsed from frontmatter onto the step.
        const structured = parseStructuredRefs(data);
        const step = steps[steps.length - 1]!;
        step.forkedFrom = structured.forkedFrom;
        step.branchStarts = structured.branchStarts;
        step.joinsInto = structured.joinsInto;
        step.joinedBy = structured.joinedBy;
        step.isFinish = data.isFinish === true;
      }
    } catch {
      /* skip unreadable step */
    }
  }
  return steps;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStepRef(value: unknown): { branch: string; step: number } | null {
  if (!isRecord(value)) return null;
  const branch = value.branch;
  const step = value.step;
  if (typeof branch !== "string") return null;
  const n = typeof step === "number" ? step : Number(step);
  if (!Number.isInteger(n) || n < 1) return null;
  return { branch, step: n };
}

function parseStepRefList(value: unknown): { branch: string; step: number }[] {
  if (!Array.isArray(value)) return [];
  return value.map(parseStepRef).filter((r): r is { branch: string; step: number } => r !== null);
}

function parseBranchList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string");
}

function parseStructuredRefs(data: Record<string, unknown>): Pick<StepFileData, "forkedFrom" | "branchStarts" | "joinsInto" | "joinedBy"> {
  return {
    forkedFrom: parseStepRef(data.forkedFrom),
    branchStarts: parseBranchList(data.branchStarts),
    joinsInto: parseStepRef(data.joinsInto),
    joinedBy: parseStepRefList(data.joinedBy),
  };
}

/**
 * Counts all step files (matching STEP_FILE_RE) in the main path and every
 * branch of a story directory. Uses only readdir — no file content reads.
 */
export async function countStepsInDir(storyDir: string): Promise<number> {
  let count = 0;

  const countInStepsDir = async (stepsDir: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(stepsDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isFile() && STEP_FILE_RE.test(e.name)) count++;
    }
  };

  const visitBranchesDir = async (branchesDir: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(branchesDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const branchDir = join(branchesDir, e.name);
      await countInStepsDir(join(branchDir, "steps"));
      await visitBranchesDir(join(branchDir, "branches"));
    }
  };

  await countInStepsDir(join(storyDir, "steps"));
  await visitBranchesDir(join(storyDir, "branches"));
  return count;
}
