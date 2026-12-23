# pb-gdd documentation

Organize markdown specs as a graph. A single npm package with three components:

| Component | Location | Purpose |
|-----------|----------|---------|
| Core | `src/core` | Service layer for all spec and config file handling, used by CLI and server ([ADR 1](adrs/0001-spec-handling-in-service-layer.md)). |
| CLI | `src/cli` | Entry point (`npx pb-gdd`). Organizes spec files; also starts the server. |
| Server | `src/server` | HTTP JSON API + WebSocket for live updates; serves the built web app. |
| Web app | `src/web` | React UI: artifact types, artifact graph, markdown editor ([web UI](web-ui.md)). |

Shared types live in `src/shared` (types only, importable by server and web).

See [configuration](configuration.md), [ADRs](adrs/0001-spec-handling-in-service-layer.md), [commands and queries](commands.md), [artifact linking](artifact-linking.md), [artifact type templates](artifact-type-templates.md), [web UI](web-ui.md), [architecture](architecture.md), [development](development.md) and [testing](testing.md).
