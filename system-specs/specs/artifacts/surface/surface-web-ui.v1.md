---
name: "Web UI"
type: "Surface"
version: 1
---

React SPA bundled by Vite into `dist/web`. Talks to [Web Server](/artifacts/service-web-server "calls") via REST (`/api/*`) and WebSocket (`/ws`) for live reload.

**Main views**

- **Graph** — interactive force-directed graph of all artifacts and their links
- **Artifacts** — table view with search and type filter
- **Types** — manage artifact type definitions
- **Tags** — manage tag configs and visual effects

**Notable components**

- `MarkdownEditor` — Monaco-based editor, lazy-loaded
- `ArtifactAutocomplete` — link suggestions while editing
- `Graph` — SVG graph rendered from the artifact relationship index
