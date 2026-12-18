import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addTag } from "./add-tag.js";
import { deleteTag } from "./delete-tag.js";
import { listTags } from "./list-tags.js";

let specsRoot: string;

beforeEach(async () => {
  specsRoot = await mkdtemp(join(tmpdir(), "graph-specs-delete-tag-"));
});

afterEach(async () => {
  await rm(specsRoot, { recursive: true, force: true });
});

describe("deleteTag", () => {
  it("dry run does not delete the file", async () => {
    await addTag(specsRoot, { name: "HotSpot" });
    const result = await deleteTag(specsRoot, { name: "HotSpot", dryRun: true });
    expect(result).toEqual({ name: "HotSpot", file: "hot-spot.json", deleted: false, dryRun: true });
    const list = await listTags(specsRoot);
    expect(list.items).toHaveLength(1);
  });

  it("deletes the tag config file", async () => {
    await addTag(specsRoot, { name: "HotSpot" });
    const result = await deleteTag(specsRoot, { name: "HotSpot" });
    expect(result).toEqual({ name: "HotSpot", file: "hot-spot.json", deleted: true, dryRun: false });
    const list = await listTags(specsRoot);
    expect(list.items).toHaveLength(0);
  });

  it("throws not-found when the tag config does not exist", async () => {
    await expect(deleteTag(specsRoot, { name: "Missing" })).rejects.toThrow("not found");
  });

  it("validates the name", async () => {
    await expect(deleteTag(specsRoot, { name: "has space" })).rejects.toThrow("tag name");
  });
});
