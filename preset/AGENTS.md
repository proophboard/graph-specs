# Instructions for AI Agents

## The golden rule: write through the CLI, not the filesystem

**Never create, edit, rename, or delete spec files directly.**
The spec files use a slug-based naming convention (`<type>-<name>.v<n>.md`) and cross-reference each other with Markdown links. Writing files directly bypasses the slug generation and skips the link-rewriting logic, which will leave the graph inconsistent.

Use the `pb-gdd` CLI for all writes. Reading spec files directly from the filesystem is fine.

```sh
node_modules/.bin/pb-gdd --help   # if installed locally
npx pb-gdd --help    # if not installed
```

## Typical workflow

### 1. Orient yourself

Use standard filesystem tools to see what's available. The specs are typically located in a `specs/` directory (e.g. `specs/`). The location is configured in `./pb.gdd.json`

```sh
ls -R specs/artifacts/          # See all artifacts grouped by type
cat specs/types/Service.json    # Check type configuration (color, icon)
cat specs/tags/HotSpot.json     # Check tag configuration
grep -r "#MyTag" specs/         # Find artifacts by tag
```

You can still use the CLI to get a JSON-ready list of types:

```sh
pb-gdd list-artifact-types
```

### 2. Read a specific artifact

Read the Markdown file directly from the filesystem. This is much faster and token-efficient than using the CLI.

```sh
cat specs/artifacts/service/my-service.v1.md
```

If you need to see the relationships (incoming/outgoing) as calculated by the engine, use:

```sh
pb-gdd get-artifact <slug>
```

### 3. Create an artifact

```sh
pb-gdd add-artifact --name "Payment Service" --type "Service" --content "Handles payment processing."
```

The command prints the new slug. Use that slug in subsequent commands.

### 4. Link artifacts

**No double-linking.** A relationship between two artifacts needs only one link in one direction. If artifact A already links to artifact B, do not add a link from B back to A — the graph engine automatically shows the relationship based on incoming and outgoing links. Adding a second link in the opposite direction creates an incoming and outgoing link in the graph, which is overkill in most situations. Only use double linking, if it absolutely makes sense.

Links live in the markdown body. To create a relationship, update the content of the source artifact to include a standard Markdown link:

```sh
pb-gdd change-artifact-markdown <slug> --content "Depends on [Database](/artifacts/database-slug)."
```

Edge labels and direction:

```markdown
[label](/artifacts/target-slug)                   # outgoing, no edge label
[label](/artifacts/target-slug "edge label")      # outgoing, with label
[label](/artifacts/target-slug "<- edge label")   # incoming (reverse direction)
```

**Emphasis edge labels as they help to understand the graph!**

**Validate link direction before writing.** The direction of an edge carries semantic meaning, as well as the edge label, and determines how the graph reads. Always ask: which artifact is the logical source of this relationship? Put the link in the source artifact as an outgoing link. If you need to mention a relationship inside the target artifact instead, use the `"<- label"` syntax to keep the source correct in the graph, but make sure that the edge label matches the link direction, see example.

Example — a page that belongs to an application:

```markdown
# Wrong: link placed in the child, edge points child → parent
# (Artifacts View content)
Part of [Web UI](/artifacts/surface-web-ui "part of")
# → graph shows: Artifacts View --part of--> Web UI  ✗

# Correct: use incoming arrow so the edge still originates from the parent
# (Artifacts View content)
Part of [Web UI](/artifacts/surface-web-ui "<- contains")
# → graph shows: Web UI --contains--> Artifacts View  ✓
```

A quick check: after creating or updating a link, run `get-artifact` on both ends and confirm that `direction: "incoming"` appears on the intended source and `direction: "outgoing"` on the intended target.

### 5. Update content

```sh
pb-gdd change-artifact-markdown <slug> --content "<full new markdown body>"
```

The frontmatter (name, type, slug, version) is always preserved.

### 6. Rename or retype

```sh
pb-gdd rename-artifact <slug> --name "New Name"
pb-gdd change-artifact-type <slug> --type "NewType"
```

Both commands update all links in the graph automatically. Use `--dry-run` to preview before committing.

### 7. Delete

```sh
pb-gdd delete-artifact <slug>
```

Fails if the artifact still has external relationships. Remove or rewrite those links first. Use `--dry-run` to check.

### 8. Work with artifact type templates

A type can have an optional template — a markdown scaffold pre-filled into new artifacts of that type. Templates are stored in the type's JSON file or can be read via CLI.

```sh
# See if a type has a template (via CLI)
pb-gdd get-artifact-type-template "Read Model"

# Or just check the type file
cat specs/types/ReadModel.json
```

To set or replace the template, use the CLI:

```sh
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

# Remove the template
pb-gdd delete-artifact-type-template "Read Model"
```

**What templates do for you:**

- When you `add-artifact` without `--content`, the template is applied automatically as the initial content.
- Every `change-artifact-markdown` call is validated against the template. It will fail if:
  - A required heading or fixed text is missing.
- Saving the artifact with the template content unchanged always passes — a new artifact can be committed as a placeholder right away.

**When writing content for a templated artifact:**

1. Replace every `%% … %%` with real text.
2. For each `%%optional%%` block: include the full section (without the `%%optional%%` markers) or remove it entirely.
3. Keep all fixed text (headings, labels) exactly as the template defined them.

### 9. Manage tag configs (optional)

Tags are plain `#Hashtag` words in a markdown body — no config needed to use them. A config adds a color, icon, and visual effects in the graph UI. You can see existing configs in `specs/tags/`.

```sh
ls specs/tags/
pb-gdd add-tag --name HotSpot --color red-500 --icon AlertCircle --effects pulse --effects override-color
pb-gdd update-tag --name HotSpot --color orange-400
pb-gdd delete-tag HotSpot
```

Tag names must start with a letter or underscore and contain only letters, digits, and underscores — matching the `#Hashtag` word in markdown.

## Pagination

`list-artifacts` returns one page at a time. The next cursor is written to stderr:

```
next: --after <slug>
```

Pass `--all` to have the CLI iterate all pages for you.

## Why the CLI, not the files?

| Concern | Direct file write | CLI |
|---|---|---|
| Slug generation | Manual, error-prone | Automatic |
| Link updates on rename/retype | None | All files updated |
| Version files (`v1`, `v2`, …) | Must manage manually | Handled |
| Type validation | None | Checked against types/ |

## Full command reference

```sh
pb-gdd --help
```
