---
name: "Rename Artifact Type"
type: "Command"
version: 1
---

Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). Renames a type and re-slugs every artifact of that type. Delegates to the [Move Artifact Engine](/artifacts/automation-move-artifact-engine "uses") via `planMoves`. Also renames the type's `.json` file if the kebab name changes. Supports `dryRun`.
