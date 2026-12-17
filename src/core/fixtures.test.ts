import { describe, expect, it } from "vitest";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, resolveSpecsRoot } from "./config.js";
import { listSpecs } from "./specs.js";

describe("fixtures/basic", () => {
  it("is a valid specs repo", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gs-"));
    try {
      await cp(join(process.cwd(), "fixtures", "basic"), dir, { recursive: true });
      const config = await loadConfig(dir);
      expect(config).not.toBeNull();
      const specs = await listSpecs(resolveSpecsRoot(dir, config!));
      expect(specs.map((s) => s.path)).toEqual([
        "artifacts/customer.md",
        "artifacts/order.md",
        "stories/place-order.md",
      ]);
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
