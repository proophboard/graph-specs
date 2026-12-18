---
name: "File Watcher"
type: "Service"
version: 1
---

Wraps Node's `fs.watch(root, { recursive: true })` (requires Node ≥ 20). Started by the [Web Server](/artifacts/service-web-server "<- contains") alongside the HTTP server. Filters events to `.md` files only and normalises path separators to forward slashes.

On any matching change it calls [WebSocket Hub](/artifacts/service-web-socket-hub "notifies").broadcast with a `{type:"changed", path}` event.

Returns a stop function that closes the watcher; called on server shutdown.
