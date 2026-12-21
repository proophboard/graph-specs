---
name: "Exclusive Lock"
type: "Automation"
version: 1
---

Process-wide write serialiser in `src/core/lock.ts`. Part of the [Core Backend](/artifacts/module-core-backend "<- contains"). Implemented as a single module-level promise chain (`queue`): every call to `exclusive(fn)` appends `fn`, so write commands never interleave within the same Node process.

Does not protect against concurrent processes (e.g. two CLI invocations simultaneously); that is handled at the filesystem level by the atomic write pattern.
