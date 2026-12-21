---
name: "New Artifact Dialog"
type: "Interaction"
version: 1
---

Modal dialog triggered from the [Artifacts View](/artifacts/surface-artifacts-view "<- opens") (toolbar button or Alt+N). Collects name and type, then calls [`add-artifact`](/artifacts/service-web-api) on the Web API. On success navigates to the new artifact's slug and triggers a data refresh.
