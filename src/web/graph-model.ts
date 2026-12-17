import type { ArtifactSummary } from "../shared/types";

/** An artifact at the other end of one or more relationships of the focused artifact. */
export interface Neighbor {
  slug: string;
  /** false for a dangling link: there is no such artifact. */
  exists: boolean;
  artifact: ArtifactSummary | null;
  /** Distinct, non-empty relationship labels, in server order. */
  labels: string[];
}

export interface GraphModel {
  incoming: Neighbor[];
  outgoing: Neighbor[];
}

/** One neighbor per artifact and direction. An artifact can show up on both sides. */
export function buildGraph(focus: ArtifactSummary, bySlug: ReadonlyMap<string, ArtifactSummary>): GraphModel {
  const model: GraphModel = { incoming: [], outgoing: [] };
  const seen = { incoming: new Map<string, Neighbor>(), outgoing: new Map<string, Neighbor>() };
  for (const rel of focus.relationships) {
    const map = seen[rel.direction];
    let neighbor = map.get(rel.slug);
    if (!neighbor) {
      const artifact = rel.exists ? (bySlug.get(rel.slug) ?? null) : null;
      neighbor = { slug: rel.slug, exists: rel.exists && artifact !== null, artifact, labels: [] };
      map.set(rel.slug, neighbor);
      model[rel.direction].push(neighbor);
    }
    if (rel.label !== "" && !neighbor.labels.includes(rel.label)) neighbor.labels.push(rel.label);
  }
  return model;
}
