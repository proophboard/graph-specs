import type { ArtifactSummary, StorySummary } from "../shared/types";

export interface RecentItem {
  kind: "artifact" | "story";
  id: string;
}

export type ResolvedRecentItem =
  | { kind: "artifact"; artifact: ArtifactSummary }
  | { kind: "story"; story: StorySummary };

export const RECENT_STORAGE_KEY = "graph-specs-recent";
export const MAX_RECENT_DISPLAY = 5;
const MAX_RECENT_STORED = 20;

export function addRecentItem(items: RecentItem[], item: RecentItem, max = MAX_RECENT_STORED): RecentItem[] {
  const rest = items.filter((existing) => !(existing.kind === item.kind && existing.id === item.id));
  return [item, ...rest].slice(0, max);
}

export function resolveRecentItems(
  items: RecentItem[],
  bySlug: ReadonlyMap<string, ArtifactSummary>,
  storiesById: ReadonlyMap<string, StorySummary>,
  limit = MAX_RECENT_DISPLAY,
): ResolvedRecentItem[] {
  const resolved: ResolvedRecentItem[] = [];
  for (const item of items) {
    if (resolved.length >= limit) break;
    if (item.kind === "artifact") {
      const artifact = bySlug.get(item.id);
      if (artifact) resolved.push({ kind: "artifact", artifact });
    } else {
      const story = storiesById.get(item.id);
      if (story) resolved.push({ kind: "story", story });
    }
  }
  return resolved;
}

export function loadRecent(): RecentItem[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is RecentItem =>
        typeof x === "object" &&
        x !== null &&
        ((x as RecentItem).kind === "artifact" || (x as RecentItem).kind === "story") &&
        typeof (x as RecentItem).id === "string" &&
        (x as RecentItem).id.length > 0,
    );
  } catch {
    return [];
  }
}

export function saveRecent(items: RecentItem[]): void {
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(items));
  } catch {}
}

export function recordRecent(item: RecentItem): void {
  const current = loadRecent();
  if (current[0]?.kind === item.kind && current[0]?.id === item.id) return;
  saveRecent(addRecentItem(current, item));
}
