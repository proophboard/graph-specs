# Commands and queries

Commands are implemented once in `src/core/` and exposed by both the CLI and the web server
(see [ADR 1](adrs/0001-spec-handling-in-service-layer.md)). Expected failures are thrown as `CommandError`
with a `code`: `validation` (HTTP 400), `conflict` (409) or `not-found` (404). The CLI exits with 1 for all of them.

## Init

Core: `initSpecs(dir, options?)` in `src/core/init.ts`.

Creates `pb.gdd.json` in `dir` and the specs directory tree:

```
specs/
  artifacts/
  stories/
  types/
  tags/
```

Fails with an error if `pb.gdd.json` already exists.

### Preset

By default `init` copies all `*.json` files from the package's `preset/types/` and `preset/tags/` directories into the
newly created `specs/types/` and `specs/tags/`. This is how you ship a curated set of artifact types and tag configs to
all users who run `pb-gdd init` in a new project.

To populate the preset, place your JSON files in `preset/types/` and `preset/tags/` at the repository root. The files
must be valid `ArtifactType` and `TagConfig` objects respectively (see `src/shared/types.ts`). Placeholder `.gitkeep`
files are ignored; only `*.json` files are copied.

Pass `--no-preset` to skip the copy and start with empty types and tags directories.

### CLI

```sh
npx pb-gdd init             # with preset
npx pb-gdd init --no-preset # skip preset
```


## Add Artifact Type

Core: `addArtifactType(specsRoot, input)` in `src/core/add-artifact-type.ts`.

Writes `<specsRoot>/types/<kebab-case-name>.json`:

```json
{
  "name": "Order Item",
  "color": "blue-2",
  "icon": "ShoppingCart"
}
```

| Field | Rules |
|-------|-------|
| `name` | Required. Unique across all types: the kebab-case name is the file name (`Order Item`, `order-item` and `OrderItem` all map to `order-item.json`), and an existing file is never overwritten. |
| `color` | A palette token, e.g. `blue-2`: one of the hues `red orange amber green teal cyan blue violet pink gray`, each in shade `1` (bright) or `2` (deep). Stored lowercase. See [Type colors](#type-colors). |
| `icon` | A [lucide](https://lucide.dev) icon name in PascalCase, e.g. `ShoppingCart`. This is the icon set prooph board uses (`lucide-react`). |

### CLI

```sh
npx pb-gdd add-artifact-type --name "Order Item" --color "blue-2" --icon ShoppingCart
```

### HTTP

```
POST /api/commands/add-artifact-type
Content-Type: application/json

{ "name": "Order Item", "color": "blue-2", "icon": "ShoppingCart" }
```

Responses: `201` with `{ name, color, icon, file }`, `400` invalid input, `409` name already exists,
`415` wrong content type.

### Type colors

A type never stores a raw color, only a palette token (`src/shared/palette.ts`). The web UI maps a token to the CSS
variables `--type-<token>` and `--type-<token>-foreground`, which every theme defines. That is what lets a custom theme
restyle all types without touching the specs. Existing types with `#hex` colors have to be changed to a token.

### Icon names

The valid names are in `src/core/icon-names.ts`, generated from the installed `lucide-react` version
(the same version as prooph board's eventflow-designer, 0.563.0). Regenerate after upgrading:
`npm run generate:icons`. `lucide-react` is a dev dependency only, used by that script.

## Update Artifact Type

Core: `updateArtifactType(specsRoot, input)` in `src/core/update-artifact-type.ts`.

Updates an existing type file. Only `color` and `icon` can be changed (same rules as in Add Artifact Type).
`name` is required to identify the type (matched via its kebab-case file name, so `order-item` finds
`Order Item`) and is never changed, so the file name and the stored name stay stable. Any other field is
rejected with a validation error, as is a call without `color` or `icon`. Unknown types fail with `not-found`.

### CLI

```sh
npx pb-gdd update-artifact-type --name "Order Item" --color "red-2" --icon Package
```

### HTTP

```
POST /api/commands/update-artifact-type
Content-Type: application/json

{ "name": "Order Item", "color": "red-2" }
```

Responses: `200` with `{ name, color, icon, file }`, `400` invalid input, `404` unknown type, `415` wrong content type.

## Rename Artifact Type

Core: `renameArtifactType(specsRoot, { name, newName, dryRun? })` in `src/core/rename-artifact-type.ts`.

Renames a type. Because artifact slugs are `<type>-<name>`, this also changes the slug of **every artifact of that
type**, so it uses the same engine as [Rename Artifact](#rename-artifact-and-change-artifact-type)
(`planMoves` in `src/core/file-plan.ts`):

1. Renames `types/<old>.json` to `types/<new>.json` and stores the new `name` (color and icon are kept).
2. Renames all versions of all artifacts of the type (`<old-type>-<name>.vN.md` -> `<new-type>-<name>.vN.md`) and
   sets `type` in their frontmatter.
3. Rewrites `/artifacts/<old-slug>` links to all moved artifacts in one pass, in all markdown files under the specs
   root (including links between the moved artifacts, and `stories/`). Link text is not changed, because artifact
   names stay the same. Older versions of artifacts of *other* types are left alone as history.

Rules:

- `name` is matched like the type file name. `newName` must contain letters or digits.
- `conflict` if a type with the new file name exists, or if a new slug is already taken, e.g. type `Ui` + name
  `Element Header` and type `UI Element` + name `Header` both give `ui-element-header`. Nothing is written then.
- A new spelling with the same kebab-case (`Component` -> `COMPONENT`) keeps file names and slugs and only updates the
  stored name and the `type` in the artifacts' frontmatter.
- `dryRun: true` computes and returns everything and writes nothing.
- Not a transaction, same as Rename Artifact: planned in memory, then the new type file is written, the artifacts are
  moved, and the old type file is removed last. Recover from a crash with git.

Result: `{ oldType, newType, name, typeFile, movedArtifacts: [{ oldSlug, newSlug }], renamedFiles, updatedFiles, dryRun }`.

```sh
npx pb-gdd rename-artifact-type Component --new-name "UI Element" --dry-run
npx pb-gdd rename-artifact-type Component --new-name "UI Element"
```

```
POST /api/commands/rename-artifact-type   { "name": "Component", "newName": "UI Element", "dryRun": false }
```

Responses: `200` with the result, `400` invalid input, `404` unknown type, `409` new type or slug exists.

## Delete Artifact Type

Core: `deleteArtifactType(specsRoot, { name, dryRun? })` in `src/core/delete-artifact-type.ts`.

Deletes `types/<kebab-name>.json`, but **only if no artifact uses the type**. Every version file of every artifact
counts, so a type is not removed while an older version still refers to it. Otherwise it fails with `conflict`,
lists the artifacts and deletes nothing. Change their type (Change Artifact Type) or delete them first.

- `name` is matched like the type file name, so `Order Item`, `order-item` and `orderItem` find the same type.
- `dryRun: true` checks and reports without deleting, and never fails because of artifacts: use `deletable`.
- Only `name` and `dryRun` are accepted. There is no force option. Deleting is irreversible outside of git.

Result: `{ type, name, deletable, deleted, dryRun, artifacts }`, where `artifacts` are the slugs that use the type.

```sh
npx pb-gdd delete-artifact-type "Order Item" --dry-run
npx pb-gdd delete-artifact-type "Order Item"
```

```
POST /api/commands/delete-artifact-type   { "name": "Order Item", "dryRun": true }
```

Responses: `200` with the result, `400` invalid input, `404` unknown type, `409` type is in use.
The CLI exits with 1 for the 409 case.

## Add / Replace Artifact Type Template

Core: `addArtifactTypeTemplate(specsRoot, input)` in `src/core/add-artifact-type-template.ts`.

Writes (or replaces) `<specsRoot>/types/<kebab-name>.template.md`. The type JSON must already exist. The template
content is validated for balanced `%% … %%` markers at save time, so an unbalanced template is rejected immediately
rather than silently producing mis-parsed validation results later.

See [Artifact Type Templates](artifact-type-templates.md) for the full template syntax and behaviour.

| Field | Rules |
|-------|-------|
| `name` | Required. Must match an existing artifact type (same matching as Add Artifact Type). |
| `content` | Required string. May be empty. `%%optional%% … %%endoptional%%` regions and `%% … %%` fill placeholders are supported. Must have balanced `%%` markers. |

Result: `{ type, file, content }`.

### CLI

```sh
pb-gdd add-artifact-type-template "Read Model" --content "## Projection Cases

%% describe each event that projects into this model %%

## Consumers

%% services or components that query this read model %%
"
```

### HTTP

```
POST /api/commands/add-artifact-type-template
Content-Type: application/json

{ "name": "Read Model", "content": "## Projection Cases\n…" }
```

Responses: `200` with `{ type, file, content }`, `400` invalid input or unbalanced markers, `404` unknown type,
`415` wrong content type.

## Get Artifact Type Template

Core: `getArtifactTypeTemplate(specsRoot, { name })` in `src/core/get-artifact-type-template.ts`.

Returns the template content for the given type. Throws `not-found` if the type has no template file.

### CLI

```sh
pb-gdd get-artifact-type-template "Read Model"
```

### HTTP

```
GET /api/types/Read%20Model/template
```

Responses: `200` with `{ type, content }`, `404` no template for this type.

## Delete Artifact Type Template

Core: `deleteArtifactTypeTemplate(specsRoot, { name })` in `src/core/delete-artifact-type-template.ts`.

Removes `<specsRoot>/types/<kebab-name>.template.md`. Throws `not-found` if no template file exists. Artifacts
already created are not affected — removing a template only stops it from being applied to future artifacts and
stops validation on future edits.

### CLI

```sh
pb-gdd delete-artifact-type-template "Read Model"
```

### HTTP

```
POST /api/commands/delete-artifact-type-template
Content-Type: application/json

{ "name": "Read Model" }
```

Responses: `200` with `{ type, file, deleted }`, `400` invalid input, `404` no template for this type,
`415` wrong content type.

## Add Artifact

Core: `addArtifact(specsRoot, input)` in `src/core/add-artifact.ts`.

An artifact is a markdown file with frontmatter and arbitrary content (the spec). It is written to
`<specsRoot>/artifacts/<slug>.v<version>.md`, where `slug` is `<type-kebab-case>-<name-kebab-case>`
(type `Entity` + name `Order Item` -> `entity-order-item.v1.md`). Add Artifact always starts with version 1:

```markdown
---
name: "Order Item"
type: "Entity"
version: 1
---

# Order Item

Free-form spec content.
```

| Field | Rules |
|-------|-------|
| `name` | Required. The slug must not exist yet, in any version: `Order Item`, `order-item` and `OrderItem` conflict within the same type. The same name under a different type gets a different slug and is allowed. |
| `type` | Required. Name of an existing [artifact type](#add-artifact-type) (matched like the type file name, case-insensitive). The canonical name from the type file is stored. |
| `content` | Optional markdown body. Trailing whitespace is trimmed. |

Frontmatter values are JSON-quoted strings (valid YAML), so names with `:`, `#` or quotes are safe.
An unknown type fails with `validation`, an existing slug with `conflict`.

### CLI

```sh
npx pb-gdd add-artifact --name "Order Item" --type Entity --content "# Order Item"
```

### HTTP

```
POST /api/commands/add-artifact
Content-Type: application/json

{ "name": "Order Item", "type": "Entity", "content": "# Order Item" }
```

Responses: `201` with `{ name, slug, type, version, file }`, `400` invalid input or unknown type, `409` artifact
exists, `415` wrong content type.

## Change Artifact Markdown

Core: `changeArtifactMarkdown(specsRoot, { slug, content })` in `src/core/change-artifact-markdown.ts`.

Replaces the markdown body of the **latest version** of an artifact. The frontmatter is kept exactly as it is, and
older versions are not touched. The file is written via temp file + atomic rename. `content: ""` clears the body;
trailing whitespace is trimmed, like in Add Artifact. Unknown artifact: `not-found`.

**Template validation:** if the artifact's type has a template configured, the submitted content is validated against
it before the file is written. The validation checks that all required headings and fixed text are present and in
order, that no `%% … %%` fill placeholders remain, and that optional regions are either fully included or fully
omitted. The only exemption is when the submitted content equals the template verbatim — a freshly created artifact
can be saved unchanged as a placeholder without filling in every section. See [Artifact Type Templates](artifact-type-templates.md).

The command does not parse or update anything else. Relationships are derived from the links in the new content
the next time an artifact is read: every query validates the cache against the files (mtime, size and inode) and
re-parses what changed. This also covers edits made outside pb-gdd, e.g. in an editor or by `git checkout`.

```sh
npx pb-gdd change-artifact-markdown entity-a --content "# New body"
```

```
POST /api/commands/change-artifact-markdown   { "slug": "entity-a", "content": "# New body" }
```

Responses: `200` with `{ name, slug, type, version, file }`, `400` invalid input, `404` unknown artifact.

## Delete Artifact

Core: `deleteArtifact(specsRoot, { slug, dryRun? })` in `src/core/delete-artifact.ts`.

Deletes all versions of an artifact, but **only if it is not part of any relationship** to another existing artifact,
in either direction: neither does it link to another artifact, nor does the latest version of another artifact link
to it (see [artifact linking](artifact-linking.md)). Otherwise it fails with `conflict`, lists the relationships, and
deletes nothing. Remove the links first, e.g. with Change Artifact Markdown.

- Links to artifacts that do not exist (dangling) and links to itself are not relationships and do not block.
- Files outside the relationship graph, i.e. stories and older versions of other artifacts, do not block either.
  If they link to the deleted artifact they are returned as `looseReferences`, because those links will point
  nowhere afterwards.
- `dryRun: true` checks and reports without deleting, and never fails because of relationships: use `deletable`.
- Only `slug` and `dryRun` are accepted. There is no force option. Deleting is irreversible outside of git.

Result: `{ slug, deletable, deleted, dryRun, files, relationships, looseReferences }`.

```sh
npx pb-gdd delete-artifact entity-b --dry-run
npx pb-gdd delete-artifact entity-b
```

```
POST /api/commands/delete-artifact   { "slug": "entity-b", "dryRun": true }
```

Responses: `200` with the result, `400` invalid input, `404` unknown artifact, `409` artifact has relationships.
The CLI exits with 1 for the 409 case.

## Rename Artifact and Change Artifact Type

Core: `renameArtifact(specsRoot, { slug, name, dryRun? })` and `changeArtifactType(specsRoot, { slug, type, dryRun? })`,
both built on `moveArtifact` in `src/core/move-artifact.ts`. Both change the slug (`<type>-<name>`), so they also
update every link to the artifact. `slug` is the current slug; any other field is rejected.

What a move does:

1. Validates: the artifact exists (`not-found`), the new type exists, something actually changes, and the new slug is
   free in any version (`conflict`). Nothing is written if validation fails.
2. Renames all versions (`<old>.vN.md` -> `<new>.vN.md`) and sets the new `name` and `type` in their frontmatter.
3. Rewrites `/artifacts/<old-slug>` links in all markdown files under the specs root (including `stories/` and the
   artifact itself). Link text is updated only if it equals the old name, so custom wording stays. Titles, spacing,
   code blocks and everything else stay byte-for-byte identical.
4. Leaves older versions of *other* artifacts alone: they are history and do not contribute relationships.

A rename that only changes capitalization (`Sidebar` -> `SIDEBAR`) keeps the slug: only the name and link texts change.

With `dryRun: true` nothing is written and the result lists what would happen.

Result: `{ oldSlug, newSlug, name, type, renamedFiles: [{ from, to }], updatedFiles, dryRun }`, with paths relative to
the specs root.

**Not a transaction.** Everything is computed in memory first. Then the new files are created (and removed again if
that fails), other files are rewritten via temp file + atomic rename, and the old files are deleted last. A crash in
the middle can still leave a partial state; recover with git (`git status`, `git checkout .`). Moves in one process
run one after another. A CLI call and a running server are not coordinated.

### CLI

```sh
npx pb-gdd rename-artifact component-sidebar --name "Side Nav" --dry-run
npx pb-gdd rename-artifact component-sidebar --name "Side Nav"
npx pb-gdd change-artifact-type component-side-nav --type Surface
```

### HTTP

```
POST /api/commands/rename-artifact        { "slug": "component-sidebar", "name": "Side Nav", "dryRun": false }
POST /api/commands/change-artifact-type   { "slug": "component-side-nav", "type": "Surface" }
```

Responses: `200` with the result, `400` invalid input or unknown type, `404` unknown artifact, `409` new slug exists.

# Queries

Queries read artifacts through the `ArtifactIndex` cache and attach their
[relationships](artifact-linking.md). They return the latest version of each artifact.

## List Artifact Types

Core: `listArtifactTypes(specsRoot)` in `src/core/list-artifact-types.ts`.

All types, sorted by name: `{ items: [{ name, color, icon, file }] }`. Invalid type files are skipped.

```sh
npx pb-gdd list-artifact-types
```

```
GET /api/types
```

## List Artifacts

Core: `listArtifacts(index, input)` in `src/core/list-artifacts.ts`. Sorted by slug, paged with a keyset cursor:
`after` is the slug of the last item of the previous page, so pages stay stable when artifacts are added or removed
between requests.

| Parameter | Description |
|-----------|-------------|
| `limit` | Page size, 1..500, default 50. |
| `after` | Cursor: `nextCursor` of the previous page. |
| `type` | Only artifacts of this type (name; matched like a file name). |
| `q` | Case-insensitive substring of name or slug. |
| `tags` | Comma-separated tag names (or array). Only artifacts that carry **all** of the given tags are returned. Matching is case-insensitive. Example: `HotSpot,Milestone1`. |
| `includeContent` | `true` to include the markdown body (without frontmatter). Default `false`. |

Result: `{ items: [{ name, slug, type, version, file, relationships, tags, content? }], nextCursor }`. `nextCursor` is
`null` on the last page. `tags` is the array of hashtag names (without `#`) extracted from the artifact's markdown body.

```sh
npx pb-gdd list-artifacts --type Event --limit 20      # JSON lines, cursor on stderr
npx pb-gdd list-artifacts --after event-todo-added
npx pb-gdd list-artifacts --all --include-content      # walk all pages
```

```
GET /api/artifacts?type=Event&limit=20&after=event-todo-added
GET /api/artifacts?tags=HotSpot%2CMilestone1
```

## Get Artifact

Core: `getArtifact(index, { slug })`. Returns one artifact with `content`, `relationships` and `tags`; `not-found` if unknown.

```sh
npx pb-gdd get-artifact component-sidebar
```

```
GET /api/artifacts/component-sidebar
```

Both queries respond with `400` for invalid parameters and `GET` only (`405` otherwise).

# Tag Config Commands

Tag configs are optional visual configurations for `#hashtags`. See [Tags](configuration.md#tags) for the full format.

## List Tags

Core: `listTags(specsRoot)` in `src/core/list-tags.ts`.

All tag configs, sorted by file name: `{ items: [{ name, color?, icon?, effects?, file }] }`. Invalid files are skipped.

```
GET /api/tags
```

## Add Tag Config

Core: `addTag(specsRoot, input)` in `src/core/add-tag.ts`.

Writes `<specsRoot>/tags/<kebab-name>.json`. Fails with `conflict` if the file already exists.

| Field | Rules |
|-------|-------|
| `name` | Required. Must start with a letter or underscore; letters, digits and underscores only (`HotSpot`, `under_construction`). The kebab-case version is the file name. |
| `color` | Optional. A palette token (`red-500`, `blue-300`, …). |
| `icon` | Optional. A lucide icon name in PascalCase (`AlertCircle`, `Clock`, …). |
| `effects` | Optional. Array of effect names. See [Tag effects](configuration.md#tag-effects) for the full list. |

```
POST /api/commands/add-tag
Content-Type: application/json

{ "name": "HotSpot", "color": "red-500", "icon": "AlertCircle", "effects": ["override-color", "pulse"] }
```

Responses: `201` with `{ name, color?, icon?, effects?, file }`, `400` invalid input, `409` name already exists.

## Update Tag Config

Core: `updateTag(specsRoot, input)` in `src/core/update-tag.ts`.

Partial update: reads the existing file, merges the provided fields, writes back. Only the passed fields are changed.
Pass `color: ""`, `icon: ""`, or `effects: []` to clear those fields. `name` is required to identify the file and
cannot be changed. Unknown tag fails with `not-found`.

```
POST /api/commands/update-tag
Content-Type: application/json

{ "name": "HotSpot", "color": "orange-500" }
```

Responses: `200` with `{ name, color?, icon?, effects?, file }`, `400` invalid input, `404` unknown tag.

## Delete Tag Config

Core: `deleteTag(specsRoot, input)` in `src/core/delete-tag.ts`.

Deletes `<specsRoot>/tags/<kebab-name>.json`. Tags have no blocking relationships: the config can always be deleted.
The `#hashtag` in any artifact's markdown is not affected — only the visual configuration is removed.

| Field | Rules |
|-------|-------|
| `name` | Required. Same matching as Add Tag Config. |
| `dryRun` | Optional. `true` returns the result without deleting. |

Result: `{ name, file, deleted, dryRun }`.

```
POST /api/commands/delete-tag
Content-Type: application/json

{ "name": "HotSpot" }
```

Responses: `200` with the result, `400` invalid input, `404` unknown tag.
