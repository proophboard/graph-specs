# Commands and queries

Commands are implemented once in `src/core/` and exposed by both the CLI and the web server
(see [ADR 1](adrs/0001-spec-handling-in-service-layer.md)). Expected failures are thrown as `CommandError`
with a `code`: `validation` (HTTP 400), `conflict` (409) or `not-found` (404). The CLI exits with 1 for all of them.

## Add Artifact Type

Core: `addArtifactType(specsRoot, input)` in `src/core/add-artifact-type.ts`.

Writes `<specsRoot>/types/<kebab-case-name>.json`:

```json
{
  "name": "Order Item",
  "color": "#3b82f6",
  "icon": "ShoppingCart"
}
```

| Field | Rules |
|-------|-------|
| `name` | Required. Unique across all types: the kebab-case name is the file name (`Order Item`, `order-item` and `OrderItem` all map to `order-item.json`), and an existing file is never overwritten. |
| `color` | Hex color code, `#rgb` or `#rrggbb`. Stored lowercase. |
| `icon` | A [lucide](https://lucide.dev) icon name in PascalCase, e.g. `ShoppingCart`. This is the icon set prooph board uses (`lucide-react`). |

### CLI

```sh
npx @proophboard/graph-specs add-artifact-type --name "Order Item" --color "#3b82f6" --icon ShoppingCart
```

### HTTP

```
POST /api/commands/add-artifact-type
Content-Type: application/json

{ "name": "Order Item", "color": "#3b82f6", "icon": "ShoppingCart" }
```

Responses: `201` with `{ name, color, icon, file }`, `400` invalid input, `409` name already exists,
`415` wrong content type.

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
npx @proophboard/graph-specs update-artifact-type --name "Order Item" --color "#ef4444" --icon Package
```

### HTTP

```
POST /api/commands/update-artifact-type
Content-Type: application/json

{ "name": "Order Item", "color": "#ef4444" }
```

Responses: `200` with `{ name, color, icon, file }`, `400` invalid input, `404` unknown type, `415` wrong content type.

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
npx @proophboard/graph-specs add-artifact --name "Order Item" --type Entity --content "# Order Item"
```

### HTTP

```
POST /api/commands/add-artifact
Content-Type: application/json

{ "name": "Order Item", "type": "Entity", "content": "# Order Item" }
```

Responses: `201` with `{ name, slug, type, version, file }`, `400` invalid input or unknown type, `409` artifact
exists, `415` wrong content type.

# Queries

Queries read artifacts through the `ArtifactIndex` cache and attach their
[relationships](artifact-linking.md). They return the latest version of each artifact.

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
| `includeContent` | `true` to include the markdown body (without frontmatter). Default `false`. |

Result: `{ items: [{ name, slug, type, version, file, relationships, content? }], nextCursor }`. `nextCursor` is
`null` on the last page.

```sh
npx @proophboard/graph-specs list-artifacts --type Event --limit 20      # JSON lines, cursor on stderr
npx @proophboard/graph-specs list-artifacts --after event-todo-added
npx @proophboard/graph-specs list-artifacts --all --include-content      # walk all pages
```

```
GET /api/artifacts?type=Event&limit=20&after=event-todo-added
```

## Get Artifact

Core: `getArtifact(index, { slug })`. Returns one artifact with `content` and `relationships`; `not-found` if unknown.

```sh
npx @proophboard/graph-specs get-artifact component-sidebar
```

```
GET /api/artifacts/component-sidebar
```

Both queries respond with `400` for invalid parameters and `GET` only (`405` otherwise).
