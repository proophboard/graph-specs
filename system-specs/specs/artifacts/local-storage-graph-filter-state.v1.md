---
name: "Graph Filter State"
type: "Local Storage"
version: 1
---

Persists the active [Graph Filter](/artifacts/component-graph-filter "<- writes") selection across page reloads.

```
key: "graph-specs-graph-filter"
value: { types: string[], tags: string[] }
```

Read on mount via `useGraphFilter`, written on every filter change.
