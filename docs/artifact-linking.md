# Artifact linking

Artifacts link to other artifacts with markdown links. The link target is `/artifacts/<slug>` (no version,
no file extension) and the optional link title describes the relationship:

```markdown
[Sidebar](/artifacts/component-sidebar "-> contains")
```

means `Overview Page ->[contains]-> Sidebar` when written in the "Overview Page" artifact.

| Title | Meaning |
|-------|---------|
| `"-> contains"` or `"contains"` | outgoing: this artifact -[contains]-> linked artifact |
| `"<- projects into"` | incoming: linked artifact -[projects into]-> this artifact |
| none, or only an arrow | relationship without a label |

Example, a read model listing the events it consumes:

```markdown
## Projection

- [Todo Added](/artifacts/event-todo-added "<- projects into")
- [Todo Closed](/artifacts/event-todo-closed "<- projects into")
```

gives `Todo Added ->[projects into]-> Todolist` and `Todo Closed ->[projects into]-> Todolist`.

## Rules

- Every relationship is visible from both ends: the source sees it as `outgoing`, the target as `incoming`.
- Only the **latest version** of an artifact contributes links. Older versions are history.
- Links to artifacts that do not exist are kept with `exists: false`, so broken links are visible.
- Identical relationships (same direction, label and artifact) are collapsed. Links to the artifact itself are ignored.
- Links inside fenced code blocks and inline code, images, and links with other targets are ignored.
- Titles may use double or single quotes. Reference-style links and autolinks are not supported.

## Relationship in query results

```json
{ "direction": "incoming", "label": "projects into", "slug": "event-todo-added", "exists": true }
```

`direction` is seen from the artifact the relationship is attached to; `slug` is the artifact at the other end.
Relationships are sorted by direction, slug, label.

## Cache

`ArtifactIndex` (`src/core/artifact-index.ts`) keeps the latest version of every artifact and the derived
relationships in memory. Because incoming relationships come from other artifacts' files, the reverse map is
rebuilt whenever any file changes.

Each query first calls `refresh()`, which lists the artifacts directory and compares mtime, size and inode of every file
with the cached values. Only new or changed files are read again, so correctness does not depend on file system
events (a `git checkout` may be missed by the watcher). The server keeps one index for its lifetime; the CLI
creates one per call and reuses its snapshot for 60 seconds, so `--all` pages are consistent. A cold index with
3000 artifacts takes about 0.4 s in the CLI.

## Renames keep links intact

[Rename Artifact and Change Artifact Type](commands.md#rename-artifact-and-change-artifact-type) change the slug and
rewrite all links to the artifact automatically.
