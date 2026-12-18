---
name: "Rename Artifact"
type: "Command"
version: 1
---

Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). Changes an artifact's name and therefore its slug. Delegates to the [Move Artifact Engine](/artifacts/automation-move-artifact-engine "uses") with `newName` set. All links across the specs root are rewritten; link text that equals the old name is updated to the new name.
