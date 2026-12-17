import type { ArtifactSummary } from "../shared/types";

/**
 * Finds artifacts for a search query. All whitespace separated terms must occur in "name type slug"
 * (case-insensitive). Names that start with the query come first, then names that contain it, then the rest;
 * within a group the server's order (by slug) is kept.
 */
export function searchArtifacts(artifacts: ArtifactSummary[], query: string, limit = 12): ArtifactSummary[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  const terms = q.split(/\s+/);
  const ranked: { artifact: ArtifactSummary; rank: number }[] = [];
  for (const artifact of artifacts) {
    const name = artifact.name.toLowerCase();
    const haystack = `${name} ${artifact.type.toLowerCase()} ${artifact.slug}`;
    if (!terms.every((t) => haystack.includes(t))) continue;
    ranked.push({ artifact, rank: name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2 });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank) // stable
    .slice(0, limit)
    .map((r) => r.artifact);
}
