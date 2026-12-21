---
name: "Add Artifact"
type: "Command"
version: 1
---

Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). Creates `artifacts/<type-kebab>-<name-kebab>.v1.md` with YAML frontmatter and an optional markdown body. Runs inside the [Exclusive Lock](/artifacts/automation-exclusive-lock "uses"). Validates that the type exists and no artifact with the same slug already exists (uses `flag: wx` on the final write as a race-free guard).
