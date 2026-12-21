---
name: "Sidebar Width"
type: "Local Storage"
version: 1
---

Persists the user's last sidebar resize position in the [Artifacts View](/artifacts/surface-artifacts-view "<- writes").

```
key: "graph-specs-sidebar-width"
value: number (pixels, clamped 320–860, default 420)
```

Read on mount, written on mouse-up after a drag.
