import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addTag } from "./add-tag.js";
import { updateTag } from "./update-tag.js";
import { listTags } from "./list-tags.js";

let specsRoot: string;

beforeEach(async () => {
  specsRoot = await mkdtemp(join(tmpdir(), "graph-specs-update-tag-"));
});

afterEach(async () => {
  await rm(specsRoot, { recursive: true, force: true });
});

describe("updateTag", () => {
  it("adds color to an existing tag", async () => {
    await addTag(specsRoot, { name: "HotSpot" });
    const result = await updateTag(specsRoot, { name: "HotSpot", color: "red-500" });
    expect(result.color).toBe("red-500");
    const list = await listTags(specsRoot);
    expect(list.items[0]!.color).toBe("red-500");
  });

  it("adds icon and effects to an existing tag", async () => {
    await addTag(specsRoot, { name: "Draft" });
    const result = await updateTag(specsRoot, { name: "Draft", icon: "FileQuestion", effects: ["dim"] });
    expect(result.icon).toBe("FileQuestion");
    expect(result.effects).toEqual(["dim"]);
  });

  it("clears color when passed empty string", async () => {
    await addTag(specsRoot, { name: "Tag", color: "blue-500" });
    const result = await updateTag(specsRoot, { name: "Tag", color: "" });
    expect(result.color).toBeUndefined();
  });

  it("clears icon when passed empty string", async () => {
    await addTag(specsRoot, { name: "Tag", icon: "Clock" });
    const result = await updateTag(specsRoot, { name: "Tag", icon: "" });
    expect(result.icon).toBeUndefined();
  });

  it("clears effects when passed empty array", async () => {
    await addTag(specsRoot, { name: "Tag", effects: ["pulse"] });
    const result = await updateTag(specsRoot, { name: "Tag", effects: [] });
    expect(result.effects).toBeUndefined();
  });

  it("preserves unchanged fields", async () => {
    await addTag(specsRoot, { name: "Tag", color: "green-500", icon: "Check", effects: ["pulse"] });
    const result = await updateTag(specsRoot, { name: "Tag", color: "red-500" });
    expect(result.icon).toBe("Check");
    expect(result.effects).toEqual(["pulse"]);
  });

  it("throws not-found for a tag that does not exist", async () => {
    await expect(updateTag(specsRoot, { name: "Missing" })).rejects.toThrow("not found");
  });

  it("validates color on update", async () => {
    await addTag(specsRoot, { name: "Tag" });
    await expect(updateTag(specsRoot, { name: "Tag", color: "hotpink" })).rejects.toThrow("color");
  });
});
