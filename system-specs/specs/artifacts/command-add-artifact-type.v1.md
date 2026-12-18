---
name: "Add Artifact Type"
type: "Command"
version: 1
---

Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). Creates `types/<kebab-name>.json` with name, color, icon, and optional category. Validates color is a known palette token, icon is a known Lucide name, and no type with that kebab name already exists.
