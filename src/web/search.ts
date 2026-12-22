import type { ArtifactSummary, StorySummary } from "../shared/types";

/**
 * Finds artifacts for a search query. All whitespace-separated terms must match (case-insensitive).
 * Terms starting with `#` are tag filters: the artifact must have that tag (case-insensitive).
 * Other terms are matched against name, type and slug as substrings.
 * Names that start with the non-tag query come first, then names that contain it, then the rest;
 * within a group the server's order (by slug) is kept.
 */
export function searchArtifacts(artifacts: ArtifactSummary[], query: string, limit = 12): ArtifactSummary[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  const allTerms = q.split(/\s+/);
  const tagTerms = allTerms.filter((t) => t.startsWith("#")).map((t) => t.slice(1));
  const textTerms = allTerms.filter((t) => !t.startsWith("#"));

  const ranked: { artifact: ArtifactSummary; rank: number }[] = [];
  for (const artifact of artifacts) {
    // Tag filter: all required tag terms must appear in the artifact's tags (case-insensitive).
    if (tagTerms.length > 0) {
      const lowerTags = artifact.tags.map((t) => t.toLowerCase());
      if (!tagTerms.every((tag) => lowerTags.includes(tag))) continue;
    }

    // Text filter: all text terms must appear in "name type slug".
    if (textTerms.length > 0) {
      const name = artifact.name.toLowerCase();
      const haystack = `${name} ${artifact.type.toLowerCase()} ${artifact.slug}`;
      if (!textTerms.every((t) => haystack.includes(t))) continue;
    }

    // Rank by text match quality (only meaningful when there are text terms).
    const name = artifact.name.toLowerCase();
    const textQuery = textTerms.join(" ");
    const rank = textTerms.length === 0 ? 0 : name.startsWith(textQuery) ? 0 : name.includes(textQuery) ? 1 : 2;
    ranked.push({ artifact, rank });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank) // stable
    .slice(0, limit)
    .map((r) => r.artifact);
}

/**
 * Finds stories for a search query. All whitespace-separated terms must match (case-insensitive)
 * against name, category and id. Names starting with the query come first, then containing it, then the rest.
 */
export function searchStories(stories: StorySummary[], query: string, limit = 12): StorySummary[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  const terms = q.split(/\s+/);

  const ranked: { story: StorySummary; rank: number }[] = [];
  for (const story of stories) {
    const name = story.name.toLowerCase();
    const haystack = `${name} ${story.category.toLowerCase()} ${story.id.toLowerCase()}`;
    if (!terms.every((t) => haystack.includes(t))) continue;

    const rank = name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2;
    ranked.push({ story, rank });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank) // stable
    .slice(0, limit)
    .map((r) => r.story);
}
