---
name: "Change Artifact Type"
type: "Command"
version: 1
---

Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). Moves an artifact to a different type, changing its slug prefix. Delegates to the [Move Artifact Engine](/artifacts/automation-move-artifact-engine "uses") with `newType` set. All links across the specs root are rewritten.
