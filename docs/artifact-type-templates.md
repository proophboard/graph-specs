# Artifact Type Templates

A type can have an optional **template** — a markdown file stored alongside its type JSON as
`<specsRoot>/types/<kebab-name>.template.md`. When a template is configured, two things happen automatically:

1. **New artifacts** of that type are pre-filled with the template content (unless `--content` is provided explicitly).
2. **Every subsequent edit** to an artifact's markdown is validated against the template before the file is written.

Templates live in the specs directory and are version-controlled alongside everything else.

## Placeholder syntax

Templates use `%% … %%` as delimiters, the same syntax as prooph board.

```markdown
## Summary

%% one-line description of what this service does %%

## Responsibilities

%% bullet list of core responsibilities %%
```

The text between `%%` is a free-form instruction for the person (or agent) filling in the artifact. It is shown
muted and italicised in the web UI's view mode, so it is visually distinct from real content.

### Optional regions

Wrap a section in `%%optional%% … %%endoptional%%` to make it all-or-nothing: either the entire section is included
(with all its fixed text), or the whole block is left out. The `%%optional%%` and `%%endoptional%%` markers themselves
must be removed when the artifact is saved — only the content inside them (or nothing at all) should remain.

```markdown
## Projection Cases

%%optional%%
### %% Event name %%

| Field | Source |
|-------|--------|
| %% field %% | %% source field on event %% |
%%endoptional%%

## Consumers

%% services or components that query this read model %%
```

If the section is included, all headings and table structure must be present. Partially including it (e.g. copying
the heading but omitting the table) is a validation error.

## Storage

| Path | Purpose |
|------|---------|
| `types/<kebab-name>.json` | Type definition (name, color, icon) |
| `types/<kebab-name>.template.md` | Template for that type (optional) |

For a type `Read Model` the files would be `types/read-model.json` and `types/read-model.template.md`. The template
file is independent of the type JSON — deleting one does not affect the other.

## Validation rules

Validation runs on every `change-artifact-markdown` call when a template is present.

| Situation | Result |
|-----------|--------|
| Content equals the template verbatim | ✅ passes (new artifact, not yet edited) |
| All required headings and text present, placeholders replaced | ✅ passes |
| Required heading or fixed text removed | ❌ fails |
| `%% placeholder %%` left in content | ❌ fails |
| `%%optional%%` / `%%endoptional%%` markers left in content | ❌ fails |
| Optional section partially included (some required lines missing) | ❌ fails |
| Optional section entirely omitted | ✅ passes |

Required text means any literal outside optional regions: headings, labels, fixed phrases. The check is
order-sensitive but whitespace-tolerant (runs of whitespace are normalised before comparison).

## Managing templates

### CLI

```sh
# Set (or replace) the template for a type — reads content from --content
pb-gdd add-artifact-type-template "Read Model" --content "## Projection Cases
..."

# Or pipe from a file
pb-gdd add-artifact-type-template "Read Model" --content "$(cat my-template.md)"

# Read back the current template
pb-gdd get-artifact-type-template "Read Model"

# Remove the template (artifacts already created are not affected)
pb-gdd delete-artifact-type-template "Read Model"
```

### HTTP

```
# Read
GET /api/types/Read%20Model/template
→ 200 { "type": "read-model", "content": "…" }
→ 404 if no template

# Set / replace
POST /api/commands/add-artifact-type-template
Content-Type: application/json

{ "name": "Read Model", "content": "## Projection Cases\n…" }
→ 200 { "type": "read-model", "file": "types/read-model.template.md", "content": "…" }

# Delete
POST /api/commands/delete-artifact-type-template
Content-Type: application/json

{ "name": "Read Model" }
→ 200 { "type": "read-model", "file": "types/read-model.template.md", "deleted": true }
```

### Web UI

Open the **Shapes** view, click a type to open the sidebar, and switch to the **Template** tab. The Monaco editor
lets you write or edit the template directly in the browser. Click **Save template** to store it. Click
**Remove template** to delete it. The Template tab uses the same editor as artifact markdown, so the full keyboard
shortcut set (Ctrl+B/I/K/S) is available.

## Effect on Add Artifact

When `add-artifact` is called without `--content` (or with `content: ""`), pb-gdd checks whether the type has a
template. If it does, the template markdown is used as the initial artifact body. This means the new artifact file
already contains the full scaffold and the user (or agent) only needs to fill in the placeholders.

If `--content` is supplied explicitly, the template is **not** applied — the provided content is used as-is. The
subsequent validation still runs on `change-artifact-markdown` once edits are made.

## Effect on Change Artifact Markdown

Before writing, `change-artifact-markdown` loads the type's template (if any) and calls `validateAgainstTemplate`.
Validation is strict but has one intentional exemption: **if the submitted content is identical to the template**
(i.e. the artifact was just created and has not been edited yet), the write succeeds without complaint. This lets a
newly created artifact be committed immediately as a placeholder without being forced to fill in every section at
once.

## Example walkthrough

```sh
# 1. Create the type
pb-gdd add-artifact-type --name "Read Model" --color "teal-500" --icon "Table" --category "Domain"

# 2. Set the template
pb-gdd add-artifact-type-template "Read Model" --content "## Projection Cases

%%optional%%
### %% Event name %%

| Field | Source |
|-------|--------|
| %% field %% | %% source field on event %% |
%%endoptional%%

## Consumers

%% services or components that query this read model %%
"

# 3. Create an artifact — template is auto-applied
pb-gdd add-artifact --name "Order List" --type "Read Model"
# → artifact file contains the full template

# 4. Fill it in
pb-gdd change-artifact-markdown read-model-order-list --content "## Projection Cases

### Order Placed

| Field | Source |
|-------|--------|
| orderId | orderId on event |
| status | \"placed\" (constant) |

## Consumers

Order History Service, Admin Dashboard
"
# → passes validation

# 5. Accidentally drop the required heading
pb-gdd change-artifact-markdown read-model-order-list --content "### Order Placed

## Consumers

Order History Service
"
# → Error: Missing required text "## Projection Cases". Keep all template headings and fixed text verbatim and in order.
```

## Implementation notes

The validation engine lives in `src/core/template-binding.ts` and has no dependencies, so it runs in both Node.js
(CLI / server) and the browser (web UI). The core functions are:

| Function | Purpose |
|----------|---------|
| `tokenizeTemplate(content)` | Splits a template into literal / placeholder / optional-open / optional-close tokens |
| `validateAgainstTemplate(template, submitted)` | Runs the full validation, returns `{ ok, errors[] }` |
| `templateHasPlaceholders(content)` | Quick test: does the template have any `%% … %%` markers? |
| `extractPlaceholders(content)` | Returns all placeholder instruction strings (for UI display) |

Templates are stored and read by `src/core/get-artifact-type-template.ts`, written by
`src/core/add-artifact-type-template.ts`, and deleted by `src/core/delete-artifact-type-template.ts`.
