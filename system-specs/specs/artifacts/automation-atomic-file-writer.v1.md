---
name: "Atomic File Writer"
type: "Automation"
version: 1
---

Write pattern used throughout the [Core Backend](/artifacts/module-core-backend "<- contains") to avoid readers ever seeing a half-written file.

```
writeFile(path + '.tmp', content)
rename(path + '.tmp', path)   // atomic on POSIX
```

The rename is atomic on POSIX (Linux, macOS): a reader always sees either the old file or the new one, never partial content.
