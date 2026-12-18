import type { ArtifactPage, ArtifactSummary } from "../shared/types.js";
import { toKebabCase } from "./add-artifact-type.js";
import { ArtifactIndex, compare, type IndexEntry } from "./artifact-index.js";
import { CommandError } from "./errors.js";

export interface ListArtifactsInput {
  /** Page size, 1..500, default 50. */
  limit?: unknown;
  /** Cursor: the slug of the last item of the previous page. */
  after?: unknown;
  /** Only artifacts of this type (name, compared like a file name). */
  type?: unknown;
  /** Case-insensitive substring match on name or slug. */
  q?: unknown;
  /**
   * Filter to artifacts that carry ALL of these tags (comma-separated string or array).
   * Comparison is case-insensitive. Example: "HotSpot,Milestone1"
   */
  tags?: unknown;
  /** Include the markdown body. Default false. */
  includeContent?: unknown;
}

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 500;

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") throw new CommandError("validation", `${field} must be a string`);
  return value;
}

function parseTags(value: unknown): string[] | undefined {
  if (value === undefined || value === "") return undefined;
  if (Array.isArray(value)) {
    return value.map((v) => {
      if (typeof v !== "string") throw new CommandError("validation", "tags must be an array of strings");
      return v.trim();
    }).filter(Boolean);
  }
  if (typeof value !== "string") throw new CommandError("validation", "tags must be a comma-separated string or array");
  const tags = value.split(",").map((s) => s.trim()).filter(Boolean);
  return tags.length > 0 ? tags : undefined;
}

function parseLimit(value: unknown): number {
  if (value === undefined || value === "") return DEFAULT_LIMIT;
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_LIMIT) {
    throw new CommandError("validation", `limit must be an integer between 1 and ${MAX_LIMIT}`);
  }
  return n;
}

export function parseBoolean(value: unknown, field: string): boolean {
  if (value === undefined || value === "" || value === false || value === "false") return false;
  if (value === true || value === "true") return true;
  throw new CommandError("validation", `${field} must be true or false`);
}

export function toSummary(index: ArtifactIndex, entry: IndexEntry): ArtifactSummary {
  return {
    name: entry.name,
    slug: entry.slug,
    type: entry.type,
    version: entry.version,
    file: entry.file,
    relationships: index.relationshipsOf(entry.slug),
    tags: entry.tags,
  };
}

/**
 * Query: List Artifacts. Returns the latest version of each artifact with its relationships,
 * sorted by slug, one page at a time. Paging uses a keyset cursor (`after` = last slug), which stays
 * stable when artifacts are added or removed between requests.
 */
export async function listArtifacts(index: ArtifactIndex, input: ListArtifactsInput = {}): Promise<ArtifactPage> {
  const limit = parseLimit(input.limit);
  const after = optionalString(input.after, "after");
  const type = optionalString(input.type, "type");
  const q = optionalString(input.q, "q")?.toLowerCase();
  const tagFilter = parseTags(input.tags)?.map((t) => t.toLowerCase());
  const includeContent = parseBoolean(input.includeContent, "includeContent");

  await index.refresh();
  const typeKey = type === undefined ? undefined : toKebabCase(type);
  const matches: IndexEntry[] = [];
  for (const entry of index.all()) {
    if (after !== undefined && compare(entry.slug, after) <= 0) continue;
    if (typeKey !== undefined && toKebabCase(entry.type) !== typeKey) continue;
    if (q !== undefined && !entry.name.toLowerCase().includes(q) && !entry.slug.includes(q)) continue;
    if (tagFilter !== undefined) {
      const entryTagsLower = entry.tags.map((t) => t.toLowerCase());
      if (!tagFilter.every((tag) => entryTagsLower.includes(tag))) continue;
    }
    matches.push(entry);
    if (matches.length > limit) break; // one extra tells us there is a next page
  }

  const pageEntries = matches.slice(0, limit);
  const items = await Promise.all(
    pageEntries.map(async (entry) => {
      const summary = toSummary(index, entry);
      return includeContent ? { ...summary, content: await index.readContent(entry) } : summary;
    }),
  );
  return { items, nextCursor: matches.length > limit ? pageEntries[pageEntries.length - 1]!.slug : null };
}
