# Configuration and init

Run `npx @proophboard/graph-specs` in a directory. The CLI looks for `pb.graph-specs.json` in the
current working directory:

```json
{
  "specsRoot": "specs/"
}
```

- `specsRoot`: directory containing the markdown specs, relative to the config file (absolute paths work too).
- `currentVersion` *(optional)*: version label written into every new artifact file path, e.g. `"v2"`. Defaults to `"v1"` when not set. Bump this when you want all future writes — both new artifacts and re-saves of existing ones — to land in a new versioned file, keeping the previous version files intact as history. Must match `v<number>` (e.g. `"v1"`, `"v2"`, `"v10"`).

### Versioning artifacts

Artifact files follow the naming convention `<slug>.v<n>.md`. All versions live alongside each other in the `artifacts/` directory; the index always displays the highest version.

By default every artifact is written to `v1`. To start a new version cycle — for example after a major design revision — set `currentVersion` in the config:

```json
{
  "specsRoot": "specs/",
  "currentVersion": "v2"
}
```

After this change:
- `add-artifact` creates `<slug>.v2.md` instead of `<slug>.v1.md`.
- `change-artifact-markdown` writes to `<slug>.v2.md`. If that file does not yet exist, it is created with frontmatter copied from the latest existing version; if it already exists, it is overwritten. Either way the previous version files are untouched.

The old `v1` files remain on disk and in version control as history. The graph shows only the highest version per slug, so as soon as a `v2` file exists for an artifact, `v1` becomes invisible in the UI but stays in git.

## Commands

| Command | Description |
|---------|-------------|
| `graph-specs` / `graph-specs serve [--port n]` | Read the config and serve the specs root with the web UI. |
| `graph-specs init` | Create the config and the specs directory. Fails if a config already exists. |
| `graph-specs help` | Usage. |

If no config exists, `serve` offers to run init (interactive terminals only; otherwise it exits with code 1 and
points to `init`).

## What init creates

```
pb.graph-specs.json      { "specsRoot": "specs/" }
specs/
  artifacts/.gitkeep
  stories/.gitkeep
  types/.gitkeep
```

The `.gitkeep` files make git track the otherwise empty directories.

## Tags

Tags are plain `#hashtags` written anywhere in an artifact's markdown body — in prose, lists or headings:

```markdown
This service has open questions. #HotSpot #Milestone1

See also [Auth Service](/artifacts/component-auth-service "-> uses").
```

A tag:
- Is recognized as `#` followed by a letter or underscore, then letters, digits or underscores (`#HotSpot`, `#under_construction`).
- Is **not** recognized inside fenced code blocks, inline code, or when `#` is followed by a space (markdown heading).
- Is case-insensitive for filtering and searching: `#HotSpot` and `#hotspot` are the same tag.
- Can be searched in the web UI by typing `#tagname` in the search box. Multiple tag terms are ANDed: `#HotSpot #Milestone1`.

Tags do not require any configuration to be used. Configuration is optional and stored in `<specsRoot>/tags/`:

```
specs/
  tags/
    hot-spot.json
    in-progress.json
```

Each file is named after the kebab-case version of the tag and contains a `TagConfig` object:

```json
{
  "name": "HotSpot",
  "color": "red-500",
  "icon": "AlertCircle",
  "effects": ["override-color", "pulse"]
}
```

| Field | Description |
|-------|-------------|
| `name` | The hashtag word without `#`. Must start with a letter or underscore. |
| `color` | Optional. A palette token (`red-500`, `blue-300`, …). Same set as artifact type colors. |
| `icon` | Optional. A lucide icon name in PascalCase (`AlertCircle`, `Clock`, …). |
| `effects` | Optional. Array of graph effects (see below). |

### Tag effects

Effects are applied to any graph node whose artifact carries that tag. Multiple effects stack.

| Effect | Description |
|--------|-------------|
| `override-color` | The tag's color replaces the type color on the node background and icon. Last tag in the markdown that has this effect and a color wins. |
| `pulse` | The node pulses in its effective color — draws attention to open issues. |
| `dashed-edges` | Incoming and outgoing edges are drawn with a dashed stroke. |
| `animated-edges` | Like `dashed-edges`, but the dashes animate (march) — signals ongoing work. |
| `dim` | The node fades to low opacity — suitable for deprecated or archived artifacts. |
| `outline-only` | The node background becomes transparent, only the outline is shown — for placeholder artifacts. |

Effects from multiple tags on the same artifact are merged: if two tags both have `pulse`, it only applies once.
For `override-color`, the last tag in the markdown extraction order wins.
