import { describe, expect, it } from "vitest";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, resolveSpecsRoot } from "./config.js";
import { ArtifactIndex } from "./artifact-index.js";
import { listArtifacts } from "./list-artifacts.js";

describe("fixtures/basic", () => {
  it("is a valid specs repo", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gs-"));
    try {
      await cp(join(process.cwd(), "fixtures", "basic"), dir, { recursive: true });
      const config = await loadConfig(dir);
      expect(config).not.toBeNull();
      const index = new ArtifactIndex(resolveSpecsRoot(dir, config!));
      const page = await listArtifacts(index);
      expect(page.items.map((i) => i.slug)).toEqual([
        "entity-customer",
        "entity-order",
        "event-order-placed",
        "read-model-order-list",
      ]);
      const order = page.items.find((i) => i.slug === "entity-order");
      expect(order?.relationships.map((r) => `${r.direction}:${r.label}:${r.slug}`)).toEqual([
        "incoming:places:entity-customer",
        "incoming:concerns:event-order-placed",
      ]);
      expect(page.items.flatMap((i) => i.relationships).every((r) => r.exists)).toBe(true);
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
