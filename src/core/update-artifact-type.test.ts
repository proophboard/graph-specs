import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifactType } from "./add-artifact-type.js";
import { updateArtifactType } from "./update-artifact-type.js";

let root: string;
const read = async (f: string) => JSON.parse(await readFile(join(root, "types", f), "utf8"));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
  await addArtifactType(root, { name: "Order Item", color: "blue-200", icon: "ShoppingCart" });
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("updateArtifactType", () => {
  it("updates color and icon, keeping the name", async () => {
    const result = await updateArtifactType(root, { name: "Order Item", color: "RED-200", icon: "Package" });
    expect(result).toEqual({ name: "Order Item", color: "red-200", icon: "Package", file: "order-item.json" });
    expect(await read("order-item.json")).toEqual({ name: "Order Item", color: "red-200", icon: "Package" });
  });

  it("updates only one field", async () => {
    await updateArtifactType(root, { name: "Order Item", icon: "Package" });
    expect(await read("order-item.json")).toEqual({ name: "Order Item", color: "blue-200", icon: "Package" });
  });

  it("sets, updates and removes category", async () => {
    await updateArtifactType(root, { name: "Order Item", category: "Backend" });
    expect(await read("order-item.json")).toMatchObject({ category: "Backend" });
    await updateArtifactType(root, { name: "Order Item", category: "UI" });
    expect(await read("order-item.json")).toMatchObject({ category: "UI" });
    // empty string removes the category
    await updateArtifactType(root, { name: "Order Item", category: "" });
    expect((await read("order-item.json")).category).toBeUndefined();
  });

  it("preserves existing category when not passed", async () => {
    await updateArtifactType(root, { name: "Order Item", category: "Backend" });
    await updateArtifactType(root, { name: "Order Item", color: "red-100" });
    expect(await read("order-item.json")).toMatchObject({ category: "Backend" });
  });

  it("finds the type by any spelling that maps to the same file, without renaming it", async () => {
    await updateArtifactType(root, { name: "order-item", color: "gray-200" });
    expect((await read("order-item.json")).name).toBe("Order Item");
  });

  it("rejects fields other than color and icon", async () => {
    await expect(
      updateArtifactType(root, { name: "Order Item", color: "gray-200", newName: "Other" } as never),
    ).rejects.toMatchObject({ code: "validation", message: expect.stringMatching(/newName/) });
    expect(await read("order-item.json")).toMatchObject({ color: "blue-200" });
  });

  it("rejects missing changes, invalid values and unknown types", async () => {
    await expect(updateArtifactType(root, { name: "Order Item" })).rejects.toMatchObject({ code: "validation", message: expect.stringMatching(/color|icon|category/) });
    await expect(updateArtifactType(root, { color: "gray-200" })).rejects.toMatchObject({ code: "validation" });
    await expect(updateArtifactType(root, { name: "Order Item", color: "red" })).rejects.toMatchObject({
      code: "validation",
    });
    await expect(updateArtifactType(root, { name: "Order Item", icon: "Nope" })).rejects.toMatchObject({
      code: "validation",
    });
    await expect(updateArtifactType(root, { name: "Missing", color: "gray-200" })).rejects.toMatchObject({
      code: "not-found",
    });
  });
});
