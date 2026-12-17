/** Types shared by the server and the web app. Keep this file free of runtime code. */

export interface SpecSummary {
  /** Path relative to the specs root, always with forward slashes. */
  path: string;
}

export interface SpecDocument extends SpecSummary {
  content: string;
}

export type ServerEvent =
  | { type: "hello" }
  | { type: "changed"; path: string };

/** An artifact type, stored as `<specsRoot>/types/<kebab-case-name>.json`. */
export interface ArtifactType {
  /** Unique across all types. The file name is the kebab-case version of it. */
  name: string;
  /** Hex color code: #rgb or #rrggbb. */
  color: string;
  /** lucide-react icon name in PascalCase, e.g. "ShoppingCart" (same icon set as prooph board). */
  icon: string;
}

/** An artifact, stored as `<specsRoot>/artifacts/<slug>.v<version>.md`. */
export interface ArtifactMeta {
  name: string;
  /** `<type-kebab>-<name-kebab>`; part of the file name. */
  slug: string;
  /** Name of the artifact type (see ArtifactType). */
  type: string;
  version: number;
}

/** Direction of a relationship, seen from the artifact it is attached to. */
export interface Relationship {
  direction: "incoming" | "outgoing";
  /** Relationship type from the link title, e.g. "contains". Empty if the link has none. */
  label: string;
  /** Slug of the artifact at the other end. */
  slug: string;
  /** false if no artifact with this slug exists (dangling link). */
  exists: boolean;
}

export interface ArtifactSummary extends ArtifactMeta {
  file: string;
  relationships: Relationship[];
  /** Markdown body without frontmatter. Only present when requested. */
  content?: string;
}

export interface ArtifactPage {
  items: ArtifactSummary[];
  /** Pass as `after` to get the next page, null on the last page. */
  nextCursor: string | null;
}
