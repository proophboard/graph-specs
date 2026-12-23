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
  | { type: "ping" }
  | { type: "changed"; path: string };

/**
 * A predefined visual effect applied to a graph node or its edges when the artifact carries the tag.
 * Multiple effects stack; they are applied on top of the artifact's type styling.
 */
export type TagEffect =
  /** Replace the type color with the tag's color on the node background and icon. */
  | "override-color"
  /** Node background pulses in its effective color — draws attention to open issues. */
  | "pulse"
  /** Incoming and outgoing edges are drawn with a dashed stroke. */
  | "dashed-edges"
  /** Dashed edges whose dashes animate (march) — signals ongoing work. */
  | "animated-edges"
  /** Node fades to low opacity — suitable for deprecated or archived artifacts. */
  | "dim"
  /** Node background becomes transparent, only the outline is shown — for placeholder artifacts. */
  | "outline-only";

/**
 * Optional configuration for a tag, stored as `<specsRoot>/tags/<kebab-name>.json`.
 * Not all tags need a config; a plain `#hashtag` with no config is valid and searchable.
 */
export interface TagConfig {
  /** The hashtag word without `#`, e.g. "HotSpot". */
  name: string;
  /** Palette token like "red-500". Optional. */
  color?: string;
  /** Lucide icon name in PascalCase, e.g. "AlertCircle". Optional. */
  icon?: string;
  /** Visual effects applied to any graph node tagged with this tag. */
  effects?: TagEffect[];
}

/** Result of List Tags. */
export interface TagConfigList {
  items: (TagConfig & { file: string })[];
}

/** An artifact type, stored as `<specsRoot>/types/<kebab-case-name>.json`. */
export interface ArtifactType {
  /** Unique across all types. The file name is the kebab-case version of it. */
  name: string;
  /** Palette token like "blue-200" (see palette.ts). Themes define what it looks like. */
  color: string;
  /** lucide-react icon name in PascalCase, e.g. "ShoppingCart" (same icon set as prooph board). */
  icon: string;
  /** Optional grouping label shown in the type list and pickers. Defaults to "Misc". */
  category?: string;
}

/** An artifact, stored as `<specsRoot>/artifacts/<type-kebab>/<slug>.v<version>.md`. */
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
  /** Slug of the artifact whose file contains the Markdown link that created this relationship. */
  definedBy: string;
}

export interface ArtifactSummary extends ArtifactMeta {
  file: string;
  relationships: Relationship[];
  /** Hashtag names extracted from the markdown body, without the `#`, preserving original casing. */
  tags: string[];
  /** Markdown body without frontmatter. Only present when requested. */
  content?: string;
}

export interface ArtifactPage {
  items: ArtifactSummary[];
  /** Pass as `after` to get the next page, null on the last page. */
  nextCursor: string | null;
}

/** Result of Rename Artifact / Change Artifact Type. Paths are relative to the specs root. */
export interface MoveArtifactResult {
  oldSlug: string;
  newSlug: string;
  name: string;
  type: string;
  /** Artifact files that got a new file name (all versions). */
  renamedFiles: { from: string; to: string }[];
  /** Files whose content changed (frontmatter and/or links), by their path after the move. */
  updatedFiles: string[];
  /** true if nothing was written. */
  dryRun: boolean;
}

/** Result of Delete Artifact. Paths are relative to the specs root. */
export interface DeleteArtifactResult {
  slug: string;
  /** true if the artifact has no relationship to another existing artifact. */
  deletable: boolean;
  /** true if files were actually deleted (never with dryRun, never when not deletable). */
  deleted: boolean;
  dryRun: boolean;
  /** All version files of the artifact. */
  files: string[];
  /** Relationships to other existing artifacts. These block the deletion. */
  relationships: Relationship[];
  /** Other files that link to the artifact but are not part of the relationship graph (stories, older versions). */
  looseReferences: string[];
}

/** Result of Delete Artifact Type. */
export interface DeleteArtifactTypeResult {
  /** The type's file name without extension, e.g. "order-item". */
  type: string;
  name: string;
  /** true if no artifact uses this type. */
  deletable: boolean;
  /** true if the type file was actually deleted (never with dryRun, never when not deletable). */
  deleted: boolean;
  dryRun: boolean;
  /** Slugs of the artifacts (any version) that use the type. These block the deletion. */
  artifacts: string[];
}

// ── Stories ──────────────────────────────────────────────────────────────────

/**
 * Unique identifier for a story: `<category-kebab>/<story-name-kebab>`.
 * Maps directly to the folder path `stories/<id>/` inside the specs root.
 */
export type StoryId = string;

/** Summary returned by list-stories. */
export interface StorySummary {
  /** `<category-kebab>/<story-name-kebab>` */
  id: StoryId;
  name: string;
  /** Display label derived from the category folder name (kebab → title-cased). */
  category: string;
  /** Total number of steps across all branches. Changes when steps are added or removed. */
  stepCount: number;
}

/** Points at one step file anywhere in the story. Branch `""` is the main path. */
export interface StoryStepRef {
  /** Branch path the referenced step lives in ("" = main path). */
  branch: string;
  /** 1-based step index within that branch (001 = step 1 of the branch). */
  step: number;
}

/** One branch of a story. The main path is the branch with path "". */
export interface StoryBranch {
  /** Kebab-case folder names joined with "/"; "" is the main path. */
  path: string;
  /** Display name: frontmatter `name` of the branch index.md, else derived from the folder name. */
  name: string;
}

/** A single step in a story, belonging to the main path or to a branch. */
export interface StoryStep {
  /** 1-based step number within its branch, matches the zero-padded file name (001 = step 1). */
  index: number;
  /** Slug of the artifact referenced by this step. */
  artifactSlug: string;
  /** Markdown body of the step file (description of the artifact's role in this step). */
  content: string;
  /** Branch path this step belongs to; "" is the main path. */
  branch: string;
  /**
   * Set only on the first step of a branch: the step of the parent path the
   * branch forks from. Null on main-path steps.
   */
  forkedFrom: StoryStepRef | null;
  /** Branch paths of the branches that start (fork) at this step. May hold several. */
  branchStarts: string[];
  /**
   * Set when this step joins into a step of another branch: the join target.
   * The referenced step records this step in its `joinedBy` list.
   */
  joinsInto: StoryStepRef | null;
  /** Steps of other branches that join into this step. */
  joinedBy: StoryStepRef[];
  /** True when this step is marked as the finish of its branch. */
  isFinish: boolean;
}

/** Full story detail returned by get-story. */
export interface StoryDetail extends StorySummary {
  /** Markdown body of index.md. */
  content: string;
  /** All steps of the story, main path first, then branches in path order. */
  steps: StoryStep[];
  /** All branches of the story, including the implicit main branch (path ""). */
  branches: StoryBranch[];
}

/** Result of Rename Artifact Type. Paths are relative to the specs root. */
export interface RenameArtifactTypeResult {
  /** File name (without extension) of the type before and after. */
  oldType: string;
  newType: string;
  name: string;
  /** The type file, renamed if the kebab-case name changed. */
  typeFile: { from: string; to: string };
  /** Artifacts of this type that got a new slug. */
  movedArtifacts: { oldSlug: string; newSlug: string }[];
  /** Artifact files that got a new file name (all versions). */
  renamedFiles: { from: string; to: string }[];
  /** Files whose content changed (frontmatter and/or links), by their path after the command. */
  updatedFiles: string[];
  dryRun: boolean;
}

/** Result of List Artifact Types. */
export interface ArtifactTypeList {
  items: (ArtifactType & { file: string })[];
}

// ── Artifact Type Templates ───────────────────────────────────────────────────

/** The template associated with an artifact type. */
export interface ArtifactTypeTemplate {
  /** Kebab-case type name. */
  type: string;
  /** Markdown content of the template. */
  content: string;
}

/** Result of Add / Replace Artifact Type Template. */
export interface ArtifactTypeTemplateResult extends ArtifactTypeTemplate {
  /** Path relative to specsRoot, e.g. "types/service.template.md". */
  file: string;
}

/** Result of Delete Artifact Type Template. */
export interface DeleteArtifactTypeTemplateResult {
  type: string;
  file: string;
  deleted: boolean;
}
