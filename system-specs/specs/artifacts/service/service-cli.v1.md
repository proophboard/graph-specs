---
name: "CLI"
type: "Service"
version: 1
---

Entry point for all `graph-specs` commands. Parses arguments via `node:util parseArgs` and delegates to [Core Backend](/artifacts/module-core-backend "uses").

Installed as the `graph-specs` binary (`npx @proophboard/graph-specs`).

Commands cover the full lifecycle: `init`, `add-artifact`, `change-artifact-markdown`, `rename-artifact`, `delete-artifact`, `list-artifacts`, `get-artifact`, and equivalents for types and tags.
