---
name: "Artifact Index"
type: "Module"
version: 1
---

In-memory cache of all artifact files in the specs root. Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). A single long-lived instance is created by the Web Server on startup and shared across all requests.

**Cache validation**

Every read query calls `refresh()` first. Refresh re-reads the `artifacts/` directory and re-parses only files whose `mtime`, `size`, or `inode` changed since the last read — always consistent with the filesystem, even after external changes like `git checkout`. Concurrent `refresh()` calls are serialised via a promise chain.

**What it stores per artifact**
- Frontmatter: slug, name, type, version
- Parsed links (relationship edges with direction and label) via the [Markdown Parser](/artifacts/information-markdown-parser)
- Extracted `#hashtag` names
- File stats (mtime, size, inode) for cache invalidation

**Relationship graph**

After every refresh that finds changes, `rebuildEdges()` turns all parsed links into a deduplicated edge map (keyed `from\0to\0label`). Stored in `byFrom` and `byTo` for O(1) lookup.
