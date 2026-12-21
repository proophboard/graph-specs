---
name: "Markdown Parser"
type: "Information"
version: 1
---

Pure utility module in `src/core/markdown.ts`. Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). No runtime dependencies. Consumed by the Artifact Index, the Move Artifact Engine, and individual commands.

**Capabilities**

| Function | Purpose |
|---|---|
| `splitFrontmatter` | Splits a `.md` file into `{ data, body }`; parses flat `key: value` YAML |
| `frontmatterBlock` | Returns the raw frontmatter text, byte-for-byte, for safe preservation |
| `updateFrontmatter` | Rewrites specific keys in-place; creates a block if none exists |
| `extractArtifactLinks` | Finds all `[text](/artifacts/<slug> "title")` links outside code; returns slug, direction, label |
| `rewriteArtifactLinks` | Rewrites links in-place (outside code and frontmatter) using a mapper function |
| `extractTags` | Extracts `#Hashtag` names outside code; deduplicates case-insensitively |

**Link direction parsing:** a title starting with `<-` marks an incoming edge; anything else (or no title) is outgoing.

**Code masking:** before regex scanning, fenced and inline code is replaced with spaces of equal length to prevent false matches.
