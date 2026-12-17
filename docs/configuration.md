# Configuration and init

Run `npx @proophboard/graph-specs` in a directory. The CLI looks for `pb.graph-specs.json` in the
current working directory:

```json
{
  "specsRoot": "specs/"
}
```

- `specsRoot`: directory containing the markdown specs, relative to the config file (absolute paths work too).

## Commands

| Command | Description |
|---------|-------------|
| `graph-specs` / `graph-specs serve [--port n]` | Read the config and serve the specs root with the web UI. |
| `graph-specs init` | Create the config and the specs directory. Fails if a config already exists. |
| `graph-specs help` | Usage. |

If no config exists, `serve` offers to run init (interactive terminals only; otherwise it exits with code 1 and
points to `init`).

## What init creates

```
pb.graph-specs.json      { "specsRoot": "specs/" }
specs/
  artifacts/.gitkeep
  stories/.gitkeep
  types/.gitkeep
```

The `.gitkeep` files make git track the otherwise empty directories.
