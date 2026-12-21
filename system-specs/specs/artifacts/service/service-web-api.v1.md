---
name: "Web API"
type: "Service"
version: 1
---

HTTP + WebSocket API exposed by the [Web Server](/artifacts/service-web-server "<- exposes"). Consumed by the Data Provider and individual interaction dialogs.

**Read endpoints**

| Endpoint | Consumer | Returns |
|---|---|---|
| `GET /api/types` | Data Provider | All artifact types |
| `GET /api/artifacts?limit&after` | Data Provider | Paged `ArtifactSummary` list |
| `GET /api/artifacts/:slug` | Artifact Sidebar | Full content + relationships |
| `GET /api/tags` | Data Provider | All tag configs |

**Write commands** (all `POST /api/commands/:name`)

| Command | Caller |
|---|---|
| `add-artifact` | New Artifact Dialog |
| `rename-artifact` | Edit Artifact Dialog |
| `change-artifact-type` | Edit Artifact Dialog |
| `delete-artifact` | Delete Artifact Dialog (dry-run + confirm) |
| `change-artifact-markdown` | Markdown Panel |
| `add-artifact-type` | Types View |
| `update-artifact-type` | Types View |
| `rename-artifact-type` | Types View |
| `delete-artifact-type` | Types View |
| `add-tag` | Tags View |
| `update-tag` | Tags View |
| `delete-tag` | Tags View |

**WebSocket** `/ws` — pushes `{type:"hello"}` on connect and `{type:"changed",path}` on every file change.
