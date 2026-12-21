---
name: "Delete Artifact"
type: "Command"
version: 1
---

Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). Deletes all version files of an artifact. Runs inside the [Exclusive Lock](/artifacts/automation-exclusive-lock "uses"). Blocked if the artifact has any relationship to another existing artifact. Dangling links and loose references outside the graph do not block but are reported. Supports `dryRun`.
