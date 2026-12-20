# graph-specs
Organize markdown specs as a graph

## What it is

graph-specs turns a folder of Markdown files into an interactive graph. Each file is an **artifact** — a service, a database table, a user story, a decision, or anything else worth tracking. Artifacts link to each other via standard Markdown links; those links become the edges of the graph.

You browse the graph in a local web UI: click any node to focus it, see its neighbors, and edit its Markdown body. Changes write directly to the files on disk, so your specs stay in version control.

## Getting started

```sh
cd my-project
npx @proophboard/graph-specs init
npx @proophboard/graph-specs serve
```

`init` creates a `pb.graph-specs.json` config file and a `specs/` directory with a preset of *types* and *tags*:

```
pb.graph-specs.json
specs/
  artifacts/
  stories/
  types/
  tags/
```

If you want to start blank, you can omit the preset with:

`npx @proophboard/graph-specs init --no-preset`

You can, of course, also change the preset to your liking in the web UI.

`serve` reads that config and starts a local server. Open the URL it prints (default: `http://localhost:4321`) to use the web UI.

The port is configurable:

```sh
npx @proophboard/graph-specs serve --port 8080
```

## Artifacts and types

An **artifact** has a name, a **type**, a unique slug, and a free-form Markdown body. Types give artifacts an icon and a color; create your types first in the *Shapes* view, then add artifacts.

Artifact files are stored as `<slug>.v<n>.md` with a YAML frontmatter block. All versions live alongside each other; only the highest version is shown.

To start writing all new artifacts and edits to a new version, set `"currentVersion": "v2"` (or any `v<number>`) in `pb.graph-specs.json`. Existing version files are left intact as history. See [docs/configuration.md](docs/configuration.md) for details.

## Linking artifacts

Write a standard Markdown link in an artifact's body to create a relationship:

```markdown
[optional label](/artifacts/other-artifact-slug)
```

The link title becomes the **edge label** on the graph:

```markdown
[text](/artifacts/slug "edge label")
```

Links are directional. The artifact containing the link has an **outgoing** relationship; the linked artifact sees it as **incoming**. The graph shows the focused artifact in the center, incoming neighbors on the left, outgoing on the right.

You can reverse the direction in the link title:

```markdown
[text](/artifacts/slug "<- edge label")
```

In the editor, type `/` to trigger autocomplete for artifact links.

## Tagging

Write `#HashtagName` anywhere in a Markdown body to tag an artifact — no configuration needed. Click any tag badge to filter the graph by that tag.

Optionally configure a tag in the *Tags* view to give it a color, an icon, and visual effects on the graph nodes (pulse, dim, dashed edges, and more).

## Full docs

See [docs/](docs/README.md).

## Real-world example

The graph-specs for `@proophboard/graph-specs` 🙃 can be found in [system-specs/](system-specs/).
If you want to view them in the Web UI, check out the repo and run:

```bash
git clone https://github.com/proophboard/graph-specs.git
cd graph-specs
npm install
npm run serve:docs
```

(`npx @proophboard/graph-specs serve` won't work from inside the repo itself — npm finds the repo's own `package.json` and tries to run a local binary instead of the published one.)
