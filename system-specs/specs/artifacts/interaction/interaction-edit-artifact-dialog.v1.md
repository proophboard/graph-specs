---
name: "Edit Artifact Dialog"
type: "Interaction"
version: 1
---

Modal dialog triggered from the [Artifacts View](/artifacts/surface-artifacts-view "<- opens") (context menu, Ctrl+E, or sidebar menu). Allows renaming and/or retyping an artifact. Calls [`rename-artifact`](/artifacts/service-web-api) and/or `change-artifact-type` in parallel. On success navigates to the new slug and triggers a data refresh.
