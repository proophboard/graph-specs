import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifact } from "./add-artifact.js";
import { addArtifactType } from "./add-artifact-type.js";
import { deleteArtifact } from "./delete-artifact.js";
import { deleteArtifactType } from "./delete-artifact-type.js";

let root: string;
const types = async () => (await readdir(join(root, "types"))).sort();

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
  await addArtifactType(root, { name: "Order Item", color: "blue-200", icon: "Box" });
  await addArtifactType(root, { name: "Event", color: "orange-200", icon: "Zap" });
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("deleteArtifactType", () => {
  it("deletes a type that no artifact uses, found by any spelling", async () => {
    const dry = await deleteArtifactType(root, { name: "orderItem", dryRun: true });
    expect(dry).toEqual({ type: "order-item", name: "Order Item", deletable: true, deleted: false, dryRun: true, artifacts: [] });
    expect(await types()).toEqual(["event.json", "order-item.json"]);

    expect(await deleteArtifactType(root, { name: "Order Item" })).toMatchObject({ deletable: true, deleted: true });
    expect(await types()).toEqual(["event.json"]);
  });

  it("is blocked while an artifact uses the type, and works after that artifact is deleted", async () => {
    await addArtifact(root, { name: "A", type: "Event" });
    const dry = await deleteArtifactType(root, { name: "Event", dryRun: true });
    expect(dry).toMatchObject({ deletable: false, deleted: false, artifacts: ["event-a"] });
    await expect(deleteArtifactType(root, { name: "event" })).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("event-a"),
    });
    expect(await types()).toEqual(["event.json", "order-item.json"]);

    await deleteArtifact(root, { slug: "event-a" });
    expect((await deleteArtifactType(root, { name: "Event" })).deleted).toBe(true);
  });

  it("counts older versions and ignores artifacts of other types", async () => {
    await addArtifact(root, { name: "A", type: "Order Item" });
    await addArtifact(root, { name: "B", type: "Event" });
    // v2 of B was moved to another type by hand: v1 still refers to Event
    await mkdir(join(root, "artifacts", "event"), { recursive: true });
    await writeFile(join(root, "artifacts", "event", "event-b.v2.md"), '---\nname: "B"\ntype: "Order Item"\nversion: 2\n---\n');
    expect((await deleteArtifactType(root, { name: "Event", dryRun: true })).artifacts).toEqual(["event-b"]);
    expect((await deleteArtifactType(root, { name: "Order Item", dryRun: true })).artifacts).toEqual(["event-b", "order-item-a"]);
  });

  it("works without an artifacts directory", async () => {
    expect((await deleteArtifactType(root, { name: "Event" })).deleted).toBe(true);
  });

  it("rejects unknown types, bad input and unknown fields", async () => {
    await expect(deleteArtifactType(root, { name: "Nope" })).rejects.toMatchObject({ code: "not-found" });
    await expect(deleteArtifactType(root, {})).rejects.toMatchObject({ code: "validation" });
    await expect(deleteArtifactType(root, { name: "Event", dryRun: "maybe" })).rejects.toMatchObject({ code: "validation" });
    await expect(deleteArtifactType(root, { name: "Event", force: true } as never)).rejects.toMatchObject({ code: "validation" });
    expect(await types()).toEqual(["event.json", "order-item.json"]);
  });
});
