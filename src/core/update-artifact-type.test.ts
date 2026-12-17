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
  await addArtifactType(root, { name: "Order Item", color: "#3b82f6", icon: "ShoppingCart" });
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("updateArtifactType", () => {
  it("updates color and icon, keeping the name", async () => {
    const result = await updateArtifactType(root, { name: "Order Item", color: "#FF0000", icon: "Package" });
    expect(result).toEqual({ name: "Order Item", color: "#ff0000", icon: "Package", file: "order-item.json" });
    expect(await read("order-item.json")).toEqual({ name: "Order Item", color: "#ff0000", icon: "Package" });
  });

  it("updates only one field", async () => {
    await updateArtifactType(root, { name: "Order Item", icon: "Package" });
    expect(await read("order-item.json")).toEqual({ name: "Order Item", color: "#3b82f6", icon: "Package" });
  });

  it("finds the type by any spelling that maps to the same file, without renaming it", async () => {
    await updateArtifactType(root, { name: "order-item", color: "#000" });
    expect((await read("order-item.json")).name).toBe("Order Item");
  });

  it("rejects fields other than color and icon", async () => {
    await expect(
      updateArtifactType(root, { name: "Order Item", color: "#000", newName: "Other" } as never),
    ).rejects.toMatchObject({ code: "validation", message: expect.stringMatching(/newName/) });
    expect(await read("order-item.json")).toMatchObject({ color: "#3b82f6" });
  });

  it("rejects missing changes, invalid values and unknown types", async () => {
    await expect(updateArtifactType(root, { name: "Order Item" })).rejects.toMatchObject({ code: "validation" });
    await expect(updateArtifactType(root, { color: "#000" })).rejects.toMatchObject({ code: "validation" });
    await expect(updateArtifactType(root, { name: "Order Item", color: "red" })).rejects.toMatchObject({
      code: "validation",
    });
    await expect(updateArtifactType(root, { name: "Order Item", icon: "Nope" })).rejects.toMatchObject({
      code: "validation",
    });
    await expect(updateArtifactType(root, { name: "Missing", color: "#000" })).rejects.toMatchObject({
      code: "not-found",
    });
  });
});
