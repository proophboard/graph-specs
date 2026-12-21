---
name: "Data Provider"
type: "App State"
version: 1
---

React context provider that is the single source of truth for the web app's data. Wraps the whole app and exposes `useData()`. Calls the [Web API](/artifacts/service-web-api "fetches from") for all data fetching and connects to the [WebSocket Hub](/artifacts/service-web-socket-hub "<- notifies") for live reload.

**Holds**
- `artifacts` — full list of `ArtifactSummary` (without content)
- `types` — all artifact type definitions
- `tagConfigs` — all configured tags
- `bySlug` — Map for O(1) artifact lookup
- `version` — integer incremented after every reload; detail views watch this to refetch their content
- `loaded` / `error` — loading state

**Behaviour**
- On mount: fetches types, all artifacts (paginated, 500/page), and tag configs in parallel.
- Opens a WebSocket to `/ws`; on `changed` events debounces 150 ms then calls `refresh()`.
- Reconnects after 1 s if the socket closes unexpectedly.
- `refresh()` is exposed so any component can trigger a reload after issuing a write command.
