import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Relationship } from "../shared/types.js";
import { extractArtifactLinks, extractTags, splitFrontmatter, type ParsedLink } from "./markdown.js";

export interface IndexEntry {
  slug: string;
  name: string;
  type: string;
  version: number;
  file: string;
  mtimeMs: number;
  size: number;
  /** Changes when a file is replaced by a rename (atomic writes), even if mtime and size look the same. */
  ino: number;
  links: ParsedLink[];
  /** Hashtag names extracted from the body, without `#`, first-seen casing. */
  tags: string[];
}

interface Edge {
  from: string;
  to: string;
  label: string;
  /** Slug of the artifact whose file contains the Markdown link that created this edge. */
  definedBy: string;
}

/** `<slug>.v<version>.md` */
export const ARTIFACT_FILE_NAME = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.v(\d+)\.md$/;
const BATCH = 64;

/**
 * In-memory index of the latest version of every artifact, with the relationships derived from the
 * links in their markdown. Every query calls `refresh()`, which validates each file by mtime, size and inode, so
 * the cache is correct even when file system events were missed (e.g. after a `git checkout`). Only new or
 * changed files are re-read.
 */
export class ArtifactIndex {
  private entries = new Map<string, IndexEntry>();
  private sorted: IndexEntry[] = [];
  private byFrom = new Map<string, Edge[]>();
  private byTo = new Map<string, Edge[]>();
  private chain: Promise<unknown> = Promise.resolve();

  private refreshedAt = -Infinity;

  /**
   * @param maxAgeMs a refresh is skipped if the last one finished less than this long ago. Default 0: always
   *   validate. Short-lived callers (the CLI) use a larger value to get one consistent snapshot.
   */
  constructor(
    readonly specsRoot: string,
    private readonly maxAgeMs = 0,
  ) {}

  /** Brings the index up to date with the file system. Concurrent calls are serialized. */
  refresh(): Promise<void> {
    const run = this.chain.then(async () => {
      if (this.maxAgeMs > 0 && Date.now() - this.refreshedAt < this.maxAgeMs) return;
      await this.doRefresh();
      this.refreshedAt = Date.now();
    });
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** All artifacts (latest versions), sorted by slug. Call `refresh()` first. */
  all(): readonly IndexEntry[] {
    return this.sorted;
  }

  get(slug: string): IndexEntry | undefined {
    return this.entries.get(slug);
  }

  relationshipsOf(slug: string): Relationship[] {
    const outgoing = (this.byFrom.get(slug) ?? []).map(
      (e): Relationship => ({ direction: "outgoing", label: e.label, slug: e.to, exists: this.entries.has(e.to), definedBy: e.definedBy }),
    );
    const incoming = (this.byTo.get(slug) ?? []).map(
      (e): Relationship => ({ direction: "incoming", label: e.label, slug: e.from, exists: this.entries.has(e.from), definedBy: e.definedBy }),
    );
    return [...outgoing, ...incoming].sort((a, b) => a.direction.localeCompare(b.direction));
  }

  /** Markdown body (without frontmatter) of the indexed version. */
  async readContent(entry: IndexEntry): Promise<string> {
    return splitFrontmatter(await readFile(join(this.specsRoot, entry.file), "utf8")).body;
  }

  /**
   * Forces the next `refresh()` to re-scan the file system. Use when a command
   * changed several files and you want the very next query to be consistent.
   */
  clearCache(): void {
    this.refreshedAt = -Infinity;
  }

  private async doRefresh(): Promise<void> {
    const artifactsDir = join(this.specsRoot, "artifacts");

    // Walk one level of subdirectories: artifacts/<type-kebab>/<slug>.v<n>.md
    // Also accept files directly in artifacts/ for backward compatibility.
    const allFiles: { relPath: string; absPath: string }[] = [];
    const walkDir = async (dir: string, prefix: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        return;
      }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          await walkDir(join(dir, entry.name), `${prefix}${entry.name}/`);
        } else if (ARTIFACT_FILE_NAME.test(entry.name)) {
          allFiles.push({ relPath: `${prefix}${entry.name}`, absPath: join(dir, entry.name) });
        }
      }
    };
    await walkDir(artifactsDir, "");

    // latest version per slug (relPath is relative to the artifacts/ dir)
    const latest = new Map<string, { relPath: string; version: number }>();
    for (const { relPath } of allFiles) {
      const fileName = relPath.includes("/") ? relPath.slice(relPath.lastIndexOf("/") + 1) : relPath;
      const m = ARTIFACT_FILE_NAME.exec(fileName);
      if (!m) continue;
      const slug = m[1] as string;
      const version = Number(m[2]);
      if (version > (latest.get(slug)?.version ?? 0)) latest.set(slug, { relPath, version });
    }

    // file stored in IndexEntry is the full path relative to specsRoot, e.g. artifacts/entity/entity-a.v1.md
    const next = new Map<string, IndexEntry>();
    const toLoad: { slug: string; file: string; absPath: string; version: number; mtimeMs: number; size: number; ino: number }[] = [];
    let changed = false;
    for (const [slug, { relPath, version }] of latest) {
      const absPath = join(artifactsDir, relPath);
      const file = `artifacts/${relPath}`;
      let s;
      try {
        s = await stat(absPath);
      } catch {
        continue; // vanished between readdir and stat
      }
      const cached = this.entries.get(slug);
      if (cached && cached.file === file && cached.mtimeMs === s.mtimeMs && cached.size === s.size && cached.ino === s.ino) {
        next.set(slug, cached);
      } else {
        toLoad.push({ slug, file, absPath, version, mtimeMs: s.mtimeMs, size: s.size, ino: s.ino });
      }
    }
    for (let i = 0; i < toLoad.length; i += BATCH) {
      await Promise.all(
        toLoad.slice(i, i + BATCH).map(async (item) => {
          try {
            const { data, body } = splitFrontmatter(await readFile(item.absPath, "utf8"));
            next.set(item.slug, {
              slug: item.slug,
              name: typeof data.name === "string" ? data.name : item.slug,
              type: typeof data.type === "string" ? data.type : "",
              version: item.version,
              file: item.file,
              mtimeMs: item.mtimeMs,
              size: item.size,
              ino: item.ino,
              links: extractArtifactLinks(body).filter((l) => l.slug !== item.slug), // no self-links
              tags: extractTags(body),
            });
          } catch {
            /* vanished between stat and read; picked up on the next refresh */
          }
        }),
      );
    }
    changed = toLoad.length > 0 || next.size !== this.entries.size;
    if (!changed) return;

    this.entries = next;
    this.sorted = [...next.values()].sort((a, b) => compare(a.slug, b.slug));
    this.rebuildEdges();
  }

  /** Turns the links of all artifacts into edges (source -[label]-> target), deduplicated. */
  private rebuildEdges(): void {
    const edges = new Map<string, Edge>();
    for (const entry of this.sorted) {
      for (const link of entry.links) {
        const edge: Edge =
          link.direction === "outgoing"
            ? { from: entry.slug, to: link.slug, label: link.label, definedBy: entry.slug }
            : { from: link.slug, to: entry.slug, label: link.label, definedBy: entry.slug };
        edges.set(`${edge.from}\0${edge.to}\0${edge.label}`, edge);
      }
    }
    this.byFrom = new Map();
    this.byTo = new Map();
    for (const edge of edges.values()) {
      (this.byFrom.get(edge.from) ?? this.byFrom.set(edge.from, []).get(edge.from)!).push(edge);
      (this.byTo.get(edge.to) ?? this.byTo.set(edge.to, []).get(edge.to)!).push(edge);
    }
  }
}

/** Plain code point comparison, so ordering is the same everywhere. */
export function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
