# 1. Spec file handling lives in a shared service layer

- Status: accepted
- Date: 2026-12-16

## Context

graph-specs has three components: a CLI, a web server, and a React web app. The CLI organizes spec files
(init, and more to come). The web server exposes the same specs for browsing. Both need to find, read,
validate and (in the CLI's case) write spec files and the `pb.graph-specs.json` config.

If each component implements its own file handling, the rules (what counts as a spec, path safety,
config resolution, directory conventions like `artifacts/` and `stories/`) drift apart and have to be
tested twice.

## Decision

All logic that handles spec files lives in a service layer in `src/core/`. Both the CLI and the web
server use it and contain no spec file handling of their own.

Rules:

1. Everything that reads, writes, lists, resolves, parses or validates spec files or the config file
   belongs in `src/core/`. This includes path resolution and path-traversal protection.
2. `src/cli/` and `src/server/` are thin adapters. The CLI handles argument parsing, prompts and output.
   The server handles HTTP/WebSocket transport and static serving. They call core services and do not
   use `node:fs` on spec files directly.
3. `src/core/` does not import from `src/cli/`, `src/server/` or `src/web/`, and has no knowledge of
   HTTP, argv, or terminal I/O. Failures are reported as errors or results, never printed.
4. `src/web/` does not access files. It only talks to the server API. Types it needs from the core
   are shared via `src/shared/` (types only).
5. Core services take their dependencies (e.g. the specs root directory) as arguments instead of
   reading `process.cwd()` or globals, so they are easy to test with temp directories.
6. Core services are covered by unit tests colocated in `src/core/`.

Infrastructure that is not about spec files (the WebSocket hub, static file serving, the file watcher
transport) stays in `src/server/`.

## Consequences

- One implementation and one test suite for spec handling. CLI and server behave consistently.
- New capabilities (e.g. link validation, graph building) are written once in the core and exposed
  through both adapters as needed.
- Slightly more indirection for simple operations.
