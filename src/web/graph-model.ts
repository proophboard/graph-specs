import type { ArtifactSummary, ArtifactType } from "../shared/types";

/** An artifact at the other end of one or more relationships of the focused artifact. */
export interface Neighbor {
  slug: string;
  /** false for a dangling link: there is no such artifact. */
  exists: boolean;
  artifact: ArtifactSummary | null;
  /** Distinct, non-empty relationship labels, in server order. */
  labels: string[];
  /** Category of the artifact's type, or undefined for missing/uncategorised artifacts. */
  category: string | undefined;
}

export interface GraphModel {
  incoming: Neighbor[];
  outgoing: Neighbor[];
}

/** One neighbor per artifact and direction. Neighbors are sorted by category (then stable insertion order). */
export function buildGraph(
  focus: ArtifactSummary,
  bySlug: ReadonlyMap<string, ArtifactSummary>,
  typeFor: (name: string) => (ArtifactType & { file: string }) | undefined,
): GraphModel {
  const model: GraphModel = { incoming: [], outgoing: [] };
  const seen = { incoming: new Map<string, Neighbor>(), outgoing: new Map<string, Neighbor>() };
  for (const rel of focus.relationships) {
    const map = seen[rel.direction];
    let neighbor = map.get(rel.slug);
    if (!neighbor) {
      const artifact = rel.exists ? (bySlug.get(rel.slug) ?? null) : null;
      const category = artifact ? typeFor(artifact.type)?.category : undefined;
      neighbor = { slug: rel.slug, exists: rel.exists && artifact !== null, artifact, labels: [], category };
      map.set(rel.slug, neighbor);
      model[rel.direction].push(neighbor);
    }
    if (rel.label !== "" && !neighbor.labels.includes(rel.label)) neighbor.labels.push(rel.label);
  }
  // Sort by category so nodes of the same category are vertically adjacent.
  // Uncategorised nodes sort last within each column.
  const byCategory = (a: Neighbor, b: Neighbor): number => {
    if (a.category === b.category) return 0;
    if (a.category === undefined) return 1;
    if (b.category === undefined) return -1;
    return a.category.localeCompare(b.category);
  };
  model.incoming.sort(byCategory);
  model.outgoing.sort(byCategory);
  return model;
}
