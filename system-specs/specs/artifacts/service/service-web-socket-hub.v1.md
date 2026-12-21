---
name: "WebSocket Hub"
type: "Service"
version: 1
---

Minimal RFC 6455 WebSocket server implemented from scratch in `src/server/websocket.ts` using Node's raw `Duplex` streams — no runtime dependency. Owned and started by the [Web Server](/artifacts/service-web-server "<- contains").

**Responsibilities**
- Performs the HTTP → WebSocket upgrade handshake (SHA-1 `Sec-WebSocket-Accept` key)
- Maintains the set of connected client sockets
- `broadcast(message)` — JSON-serialises and sends a framed text message to all clients
- Handles incoming ping frames (replies with pong) and close frames (echoes and drops the socket)
- Cleans up dead sockets on `close` and `error` events

**Messages sent**

| Event | Payload | When |
|---|---|---|
| `hello` | `{type:"hello"}` | Immediately after a client upgrades |
| `changed` | `{type:"changed", path}` | Whenever the File Watcher detects a `.md` change |
