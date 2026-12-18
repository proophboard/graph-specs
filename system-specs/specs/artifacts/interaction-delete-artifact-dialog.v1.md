---
name: "Delete Artifact Dialog"
type: "Interaction"
version: 1
---

Confirmation dialog triggered from the [Artifacts View](/artifacts/surface-artifacts-view "<- opens") (context menu, Delete/Backspace key, or sidebar menu). On open performs a dry-run `delete-artifact` call to the [Web API](/artifacts/service-web-api) to check for blocking relationships. Confirm is disabled if relationships exist. On confirm calls the real delete, then refreshes data and navigates to the next artifact.
