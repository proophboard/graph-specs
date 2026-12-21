---
name: "Move Artifact Engine"
type: "Automation"
version: 1
---

Shared engine in `src/core/move-artifact.ts` + `src/core/file-plan.ts` for commands that change artifact slugs. Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). Runs inside the [Exclusive Lock](/artifacts/automation-exclusive-lock "uses").

**Two-phase approach**

1. **Plan** (`planMoves`) — reads all files, computes changes in memory:
   - renames artifact files for all versions of each moved slug
   - rewrites frontmatter (name, type) in every version
   - rewrites links in every `.md` in the specs root (skips older versions of unrelated artifacts)
   - updates link text when it equals the old artifact name
   - detects slug conflicts before writing anything

2. **Execute** (`executePlan`) — applies the plan:
   - creates new files first with `flag: wx` (rolls back all if any fail)
   - rewrites in-place files via [Atomic File Writer](/artifacts/automation-atomic-file-writer "uses")
   - deletes old files last

Supports `dryRun`: returns the full plan without calling `executePlan`.
