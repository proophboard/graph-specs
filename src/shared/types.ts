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
