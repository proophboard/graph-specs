---
name: "Change Artifact Markdown"
type: "Command"
version: 1
---

Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). Replaces the markdown body of the latest version of an artifact, leaving frontmatter byte-for-byte identical. Runs inside the [Exclusive Lock](/artifacts/automation-exclusive-lock "uses"). Writes via [Atomic File Writer](/artifacts/automation-atomic-file-writer "uses") (write to `.tmp`, then rename).
