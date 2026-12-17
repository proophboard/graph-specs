# Commands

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
