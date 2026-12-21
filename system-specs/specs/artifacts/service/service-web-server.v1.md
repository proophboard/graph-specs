---
name: "Web Server"
type: "Service"
version: 1
---

HTTP server built on `node:http`, binding to `127.0.0.1` only. Delegates all business logic to [Core Backend](/artifacts/module-core-backend "uses") and serves the [Web UI](/artifacts/surface-web-ui "serves") as bundled static files.

**Endpoints**

| Endpoint | Description |
|---|---|
| `GET /api/artifacts` | Paged artifact list with relationships |
| `GET /api/artifacts/:slug` | Single artifact with full content |
| `POST /api/commands/:name` | Invoke a core write command |
| `GET /api/specs` | List all markdown files |
| `GET /api/specs/:path` | Read one markdown file |
| `WS /ws` | Push `hello` and `changed` events |
