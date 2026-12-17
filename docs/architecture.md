# Architecture

```
specs dir (markdown, git-versioned)
        │  read / fs.watch
        ▼
   server (node:http)  ── /api/*  ──►  web app (React)
        │               ── /ws     ──►  live "changed" events
        └── serves dist/web (static, SPA fallback)
        ▲
       CLI (`npx @proophboard/graph-specs`)
```

## Dependencies

Only dev dependencies: `typescript`, `vite`, `vitest`, `react`, `react-dom`, `monaco-editor`, `react-markdown`, `remark-gfm`, `lucide-react` (icons in the web app, and the icon name list for the server), plus `@types/*`. All of them are bundled by Vite into `dist/web`; Monaco is a lazy chunk that is only loaded when someone edits markdown, and it is served locally, never from a CDN.
The runtime uses Node built-ins only (`node:http`, `node:util` `parseArgs`, `node:fs`), including a
minimal WebSocket implementation in `src/server/websocket.ts`. Because React is bundled by Vite into
`dist/web`, the published package has no runtime dependencies, which keeps `npx` startup fast.

## Build outputs

- `tsc` compiles `src/cli`, `src/core`, `src/server`, `src/shared` to `dist/` (ESM, NodeNext).
- `vite build` bundles `src/web` to `dist/web`.
- `package.json#bin` points to `dist/cli/index.js`.

## HTTP API

| Endpoint | Description |
|----------|-------------|
| `GET /api/specs` | List of `{ path }` for all `.md` files (ignores dot-dirs, `node_modules`, `dist`). |
| `POST /api/commands/<name>` | Invoke a core command, see [commands](commands.md). |
| `GET /api/artifacts`, `GET /api/artifacts/<slug>` | Paged artifact queries with relationships, see [commands](commands.md). |
| `GET /api/specs/<path>` | `{ path, content }` of one markdown file. Path traversal is rejected. |
| `WS /ws` | Server pushes `{type:"hello"}` and `{type:"changed", path}` events. |

The server binds to `127.0.0.1` only.
