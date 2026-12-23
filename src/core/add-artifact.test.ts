import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifact } from "./add-artifact.js";
import { addArtifactType } from "./add-artifact-type.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
  await addArtifactType(root, { name: "Entity", color: "blue-200", icon: "Box" });
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("addArtifact", () => {
  it("writes artifacts/<type>-<name>.v1.md with frontmatter and content", async () => {
    const result = await addArtifact(root, { name: "Order Item", type: "entity", content: "# Order Item\n\nSpecs.\n\n" });
    expect(result).toEqual({
      name: "Order Item",
      slug: "entity-order-item",
      type: "Entity", // canonical name from the type file
      version: 1,
      file: "artifacts/entity/entity-order-item.v1.md",
    });
    expect(await readFile(join(root, "artifacts", "entity", "entity-order-item.v1.md"), "utf8")).toBe(
      '---\nname: "Order Item"\ntype: "Entity"\nversion: 1\n---\n\n# Order Item\n\nSpecs.\n',
    );
  });

  it("works without content and escapes special characters in the name", async () => {
    await addArtifact(root, { name: 'Say "hi": #1', type: "Entity" });
    expect(await readFile(join(root, "artifacts", "entity", "entity-say-hi-1.v1.md"), "utf8")).toBe(
      '---\nname: "Say \\"hi\\": #1"\ntype: "Entity"\nversion: 1\n---\n',
    );
  });

  it("rejects an existing name or slug, in any version", async () => {
    await addArtifact(root, { name: "Order", type: "Entity" });
    await expect(addArtifact(root, { name: "order", type: "entity" })).rejects.toMatchObject({ code: "conflict" });
    await mkdir(join(root, "artifacts", "entity"), { recursive: true });
    await writeFile(join(root, "artifacts", "entity", "entity-invoice.v3.md"), "x");
    await expect(addArtifact(root, { name: "Invoice", type: "Entity" })).rejects.toMatchObject({ code: "conflict" });
    expect((await readdir(join(root, "artifacts", "entity"))).sort()).toEqual(["entity-invoice.v3.md", "entity-order.v1.md"]);
  });

  it("allows the same name under a different type", async () => {
    await addArtifactType(root, { name: "Event", color: "orange-200", icon: "Zap" });
    await addArtifact(root, { name: "Order Placed", type: "Entity" });
    await expect(addArtifact(root, { name: "Order Placed", type: "Event" })).resolves.toMatchObject({
      slug: "event-order-placed",
    });
  });

  it("does not treat a longer slug with the same prefix as a conflict", async () => {
    await addArtifact(root, { name: "Order Item", type: "Entity" });
    await expect(addArtifact(root, { name: "Order", type: "Entity" })).resolves.toMatchObject({ slug: "entity-order" });
  });

  it("rejects an unknown type and creates nothing", async () => {
    await expect(addArtifact(root, { name: "Order", type: "Nope" })).rejects.toMatchObject({
      code: "validation",
      message: expect.stringMatching(/does not exist/),
    });
    await expect(readdir(join(root, "artifacts"))).rejects.toThrow();
  });

  it("works when the types dir does not exist at all", async () => {
    const empty = await mkdtemp(join(tmpdir(), "gs-"));
    try {
      await mkdir(join(empty, "artifacts"));
      await expect(addArtifact(empty, { name: "A", type: "Entity" })).rejects.toMatchObject({ code: "validation" });
    } finally {
      await rm(empty, { recursive: true });
    }
  });

  it.each([
    [{ type: "Entity" }, /name/],
    [{ name: "!!!", type: "Entity" }, /name/],
    [{ name: "A" }, /type/],
    [{ name: "A", type: "Entity", content: 5 }, /content/],
  ])("rejects invalid input %j", async (input, message) => {
    await expect(addArtifact(root, input)).rejects.toMatchObject({ code: "validation", message: expect.stringMatching(message) });
  });
});

describe("addArtifact with currentVersion", () => {
  it("writes to the versioned file path when currentVersion is set", async () => {
    const result = await addArtifact(root, { name: "Order Item", type: "entity", content: "# v2\n", currentVersion: "v2" });
    expect(result).toMatchObject({
      name: "Order Item",
      slug: "entity-order-item",
      version: 2,
      file: "artifacts/entity/entity-order-item.v2.md",
    });
    const text = await readFile(join(root, "artifacts", "entity", "entity-order-item.v2.md"), "utf8");
    expect(text).toContain("version: 2");
    expect(text).toContain("# v2");
  });

  it("defaults to v1 when currentVersion is omitted", async () => {
    const result = await addArtifact(root, { name: "Widget", type: "entity" });
    expect(result.file).toBe("artifacts/entity/entity-widget.v1.md");
    expect(result.version).toBe(1);
  });

  it("still detects a conflict when any version of the slug already exists", async () => {
    await addArtifact(root, { name: "Order Item", type: "entity", currentVersion: "v1" });
    await expect(addArtifact(root, { name: "Order Item", type: "entity", currentVersion: "v2" })).rejects.toMatchObject({
      code: "conflict",
    });
  });
});
