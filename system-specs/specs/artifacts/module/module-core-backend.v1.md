---
name: "Core Backend"
type: "Module"
version: 1
---

All business logic for managing artifacts, types, tags, and specs files. Shared by both the CLI and the Web Server. Uses Node built-ins only — no runtime dependencies.

**Key modules**

- Markdown Parser — frontmatter parsing, link extraction/rewriting, tag extraction
- Artifact Index — in-memory cache with mtime/inode-based invalidation
- Exclusive Lock — serialises all writes within a process
- Atomic File Writer — write-to-tmp-then-rename pattern
- Move Artifact Engine — plan-then-execute engine for slug changes

**Write commands:** Add Artifact, Change Artifact Markdown, Rename Artifact, Change Artifact Type, Delete Artifact, Add/Update/Rename/Delete Artifact Type, Add/Update/Delete Tag
