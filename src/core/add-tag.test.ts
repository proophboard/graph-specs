import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addTag } from "./add-tag.js";
import { listTags } from "./list-tags.js";

let specsRoot: string;

beforeEach(async () => {
  specsRoot = await mkdtemp(join(tmpdir(), "graph-specs-add-tag-"));
});

afterEach(async () => {
  await rm(specsRoot, { recursive: true, force: true });
});

describe("addTag", () => {
  it("creates a tag config file with name only", async () => {
    const result = await addTag(specsRoot, { name: "HotSpot" });
    expect(result).toMatchObject({ name: "HotSpot", file: "hot-spot.json" });
    const list = await listTags(specsRoot);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ name: "HotSpot" });
  });

  it("creates a tag config file with all fields", async () => {
    const result = await addTag(specsRoot, {
      name: "InProgress",
      color: "blue-500",
      icon: "Clock",
      effects: ["override-color", "animated-edges"],
    });
    expect(result).toMatchObject({
      name: "InProgress",
      color: "blue-500",
      icon: "Clock",
      effects: ["override-color", "animated-edges"],
      file: "in-progress.json",
    });
  });

  it("throws conflict when tag already exists", async () => {
    await addTag(specsRoot, { name: "HotSpot" });
    await expect(addTag(specsRoot, { name: "HotSpot" })).rejects.toThrow("already exists");
  });

  it("validates name must start with letter or underscore", async () => {
    await expect(addTag(specsRoot, { name: "123bad" })).rejects.toThrow("tag name");
    await expect(addTag(specsRoot, { name: "" })).rejects.toThrow("tag name");
    await expect(addTag(specsRoot, { name: "has space" })).rejects.toThrow("tag name");
  });

  it("validates color must be a palette token", async () => {
    await expect(addTag(specsRoot, { name: "Tag", color: "hotpink" })).rejects.toThrow("color");
  });

  it("validates icon must be a known lucide name", async () => {
    await expect(addTag(specsRoot, { name: "Tag", icon: "NotAnIcon" })).rejects.toThrow("icon");
  });

  it("validates effects must be from the allowed set", async () => {
    await expect(addTag(specsRoot, { name: "Tag", effects: ["glow"] })).rejects.toThrow("unknown effect");
  });

  it("omits color/icon/effects from file when not provided", async () => {
    await addTag(specsRoot, { name: "Plain" });
    const list = await listTags(specsRoot);
    const item = list.items[0]!;
    expect(item.color).toBeUndefined();
    expect(item.icon).toBeUndefined();
    expect(item.effects).toBeUndefined();
  });
});
