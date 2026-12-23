# Web UI

React app in `src/web`, built by Vite into `dist/web` and served by the server. It only talks to the server API
(`/api/...` and the `/ws` WebSocket), never to files ([ADR 1](adrs/0001-spec-handling-in-service-layer.md)).

## Layout

- **Topbar:** prooph board logo on the left, top menu on the right. The menu has the theme settings (Light, Dark, System).
- **Left bar:** switches between Artifacts and Artifact types. Stories come later.
- **Right sidebar:** details of the selected type or the focused artifact.

The URL hash holds the state, so views can be linked and survive a reload: `#/artifacts/<slug>`, `#/types/<kebab-name>`.

## Artifact types

A list of all types with their icon on the type color. Clicking a type opens the sidebar with two tabs:

- **Details** — rename, color picker, icon picker, delete. Rename uses Rename Artifact Type, so the slugs of its artifacts and all links change with it. Delete first asks the server with `dryRun` and lists the artifacts that block it. "New type" creates one.
- **Template** — write or edit the markdown template for this type. New artifacts of this type are pre-filled with the template, and every markdown edit is validated against it. See [Artifact Type Templates](artifact-type-templates.md).

## Artifacts

The focused artifact is in the middle. Incoming relationships are on the left with arrows pointing to it, outgoing
ones on the right, each edge labeled with the relationship. Links to artifacts that do not exist are drawn dashed.
Without a slug in the URL, the first artifact returned by the server is focused. Clicking a neighbor focuses it;
the search in the top bar finds artifacts by name, type or slug.

The sidebar shows icon, type, version and the markdown, and offers Rename, Change type and Delete (again with a
`dryRun` check first, listing the relationships that block it).

### Specification (markdown)

- **View mode** renders the markdown. Links like `/artifacts/<slug>` focus that artifact.
- **Edit mode** is a Monaco editor. Switch with the Edit / Save button, or by double-clicking the rendered text:
  the editor opens on the source line you clicked (the renderer knows the line of every block).
- Changes are **saved automatically** 800 ms after the last keystroke, and when you leave the artifact. Save (or
  Ctrl+S) saves right away and returns to view mode.
- If the file changes on disk while you edit, a notice offers to load the disk version; otherwise your next
  autosave wins.
- **Linking artifacts:** type `/art` (at the line start or after a space) to open the artifact autocomplete.
  Keep typing to filter: the first word selects a type by prefix (`/artifacts inter` -> Interaction), further words
  filter by name (`/artifacts interaction drag`). If the first word is no type, all words filter by name. Arrows,
  Enter and Esc work as usual. Picking an artifact replaces the trigger with `[Name](/artifacts/<slug> "-> ")` and
  puts the cursor in the relationship label, so you type e.g. `contains` right away. The last entry, "New artifact",
  opens the create dialog prefilled with the type and name from the query and links the new artifact.
  Only the current line before the cursor is checked, so a `/artifacts` elsewhere never reopens the popup; Esc
  dismisses the trigger until you type a new one. The mechanism is the same as prooph board's `@mention` and
  `:::` element autocomplete: a React popup fed by `onDidChangeModelContent`, with keys forwarded from
  `onKeyDown`; Monaco's own suggest widget is not used.
- **Tagging:** type `#` immediately followed by a letter or underscore (e.g. `#H`) to open the tag autocomplete.
  Only tags that have a configuration entry (created in the *Tags* view) appear in the list; each row shows the
  tag's icon and color. Continue typing to filter by prefix — `#Hot` narrows to `#HotSpot`. Arrows, Enter and Esc
  work as with the artifact autocomplete. Picking a tag replaces the `#…` trigger with `#TagName`. Tags without a
  config entry can still be written by hand and work normally; the popup simply does not show unconfigured names.
  A bare `#` or `##` does not trigger the popup, so Markdown headings are unaffected.

The data refreshes by itself: the server reports changed files over the WebSocket, and the app reloads types and
artifacts.

## Themes

Light and dark are both "soft", like prooph board's soft light and soft dark. Colors are CSS variables with the same
names as in prooph board (`--background`, `--card`, `--border`, ... as HSL triples) in `src/web/styles.css`. The
`html` element carries `dark` in dark mode, and always `soft-colors`, which is the hook for custom themes later.

### Type colors

A type stores a palette token such as `blue-2` ([commands](commands.md#type-colors)), never a raw color. Every
theme defines two variables per token, `--type-blue-2` (the vivid base color) and `--type-blue-2-foreground` (text and
icon on a tint of it), in `src/web/palette.css`. Badges and chips are a translucent tint of the base color with
foreground text of the same hue (dark text in light themes, light text in dark themes); graph edges are gradients
from the source type's color to the target type's color. The palette is 10 hues (`red orange amber green teal cyan blue violet pink gray`) in
shade `1` (bright) and `2` (deep). A custom theme only has to redefine these variables to restyle all types,
and the specs stay untouched. The color picker shows exactly these tokens.
