# Development

Requires Node.js >= 20.

```sh
npm install
npm run build        # build node code and web app into dist/
npm test             # vitest
npm run typecheck    # tsc for node and web code
```

## Running

```sh
node dist/cli/index.js serve --port 4321   # after npm run build; uses ./pb.graph-specs.json
```

Hot-reload UI development, in two terminals:

```sh
npm run dev:server   # alias of `npm run sandbox`: API + WebSocket on :4321 serving .temp/sandbox (see testing.md)
npm run dev:web      # Vite dev server, proxies /api and /ws to :4321
```

Set `GRAPH_SPECS_PORT` if the API runs on another port.

## Layout

```
src/cli/      CLI entry (bin)
src/core/     Service layer: all spec/config file handling (see ADR 0001)
src/server/   HTTP API, WebSocket hub, file watcher
src/web/      React app (Vite root)
src/shared/   Types shared by server and web
fixtures/     Committed example specs repos for tests and the sandbox
scripts/      Dev scripts (sandbox, generate-icon-names)
docs/         This documentation
```

Tests are colocated as `*.test.ts` next to the code.
