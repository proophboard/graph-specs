---
name: "Markdown Editor"
type: "Component"
version: 1
---

Monaco-based editor, lazy-loaded to keep the initial bundle small. Activated from within the Markdown Panel when a user starts editing. Provides two inline autocomplete popups:

- **Artifact link autocomplete** — triggered by typing `/art` (at the line start or after a space). Filters by type prefix and artifact name as you continue typing. Picking an entry inserts `[Name](/artifacts/<slug> "-> ")` with the cursor inside the relationship label slot. A "New artifact" row at the bottom opens the create dialog prefilled from the query.

- **Tag autocomplete** — triggered by typing `#` followed immediately by a letter or underscore (e.g. `#H`). Shows only configured tags (those with an entry in the *Tags* view), each with its icon and color. Continue typing to filter by prefix. Picking a tag replaces the `#…` trigger with `#TagName`. A bare `#` or `##` does not trigger the popup, leaving Markdown headings unaffected.

Both popups use the same mechanism: a React popup (portal into `document.body`) fed by `onDidChangeModelContent`, with arrow keys and Enter forwarded via `onKeyDown` through an imperative handle; Monaco's built-in suggest widget is not involved.
