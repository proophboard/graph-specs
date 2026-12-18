# Instructions for AI Agents

## The golden rule: write through the CLI, not the filesystem

**Never create, edit, rename, or delete spec files directly.**
The spec files use a slug-based naming convention (`<type>-<name>.v<n>.md`) and cross-reference each other with Markdown links. Writing files directly bypasses the slug generation and skips the link-rewriting logic, which will leave the graph inconsistent.

Use the `graph-specs` CLI for all writes. Reading spec files directly from the filesystem is fine.

```sh
node_modules/.bin/graph-specs --help   # if installed locally
npx @proophboard/graph-specs --help    # if not installed
```

## Typical workflow

### 1. Orient yourself

```sh
graph-specs list-artifact-types
```

This lists every type (service, table, decision, …) with its name, color, and icon. You need the exact type names for subsequent commands.

```sh
graph-specs list-artifacts --all --include-content
```

Stream every artifact with its relationships and markdown body. Pipe through `jq` or process line-by-line (each line is one JSON object).

### 2. Read a specific artifact

```sh
graph-specs get-artifact <slug>
```

Returns the full markdown body, frontmatter, and all incoming/outgoing relationships as JSON.

### 3. Create an artifact

```sh
graph-specs add-artifact --name "Payment Service" --type "Service" --content "Handles payment processing."
```

The command prints the new slug. Use that slug in subsequent commands.

### 4. Link artifacts

**No double-linking.** A relationship between two artifacts needs only one link in one direction. If artifact A already links to artifact B, do not add a link from B back to A — the graph engine automatically shows the relationship based on incoming and outgoing links. Adding a second link in the opposite direction creates an incoming and outgoing link in the graph, which is overkill in most situations. Only use double linking, if it absolutely makes sense.

Links live in the markdown body. To create a relationship, update the content of the source artifact to include a standard Markdown link:

```sh
graph-specs change-artifact-markdown <slug> --content "Depends on [Database](/artifacts/database-slug)."
```

Edge labels and direction:

```markdown
[label](/artifacts/target-slug)                   # outgoing, no edge label
[label](/artifacts/target-slug "edge label")      # outgoing, with label
[label](/artifacts/target-slug "<- edge label")   # incoming (reverse direction)
```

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
graph-specs change-artifact-markdown <slug> --content "<full new markdown body>"
```

The frontmatter (name, type, slug, version) is always preserved.

### 6. Rename or retype

```sh
graph-specs rename-artifact <slug> --name "New Name"
graph-specs change-artifact-type <slug> --type "NewType"
```

Both commands update all links in the graph automatically. Use `--dry-run` to preview before committing.

### 7. Delete

```sh
graph-specs delete-artifact <slug>
```

Fails if the artifact still has relationships. Remove or rewrite those links first. Use `--dry-run` to check.

### 8. Manage tag configs (optional)

Tags are plain `#Hashtag` words in a markdown body — no config needed to use them. A config adds a color, icon, and visual effects in the graph UI.

```sh
graph-specs list-tags
graph-specs add-tag --name HotSpot --color red-500 --icon AlertCircle --effects pulse --effects override-color
graph-specs update-tag --name HotSpot --color orange-400
graph-specs delete-tag HotSpot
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
graph-specs --help
```
