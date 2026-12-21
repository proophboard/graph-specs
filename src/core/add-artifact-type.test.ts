import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifactType, toKebabCase } from "./add-artifact-type.js";
import { CommandError } from "./errors.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("toKebabCase", () => {
  it("handles spaces, camelCase and symbols", () => {
    expect(toKebabCase("Order Item")).toBe("order-item");
    expect(toKebabCase("OrderItem")).toBe("order-item");
    expect(toKebabCase("HTTPServer")).toBe("http-server");
    expect(toKebabCase("  user_profile! ")).toBe("user-profile");
    expect(toKebabCase("!!!")).toBe("");
  });
});

describe("addArtifactType", () => {
  it("writes types/<kebab-name>.json", async () => {
    const result = await addArtifactType(root, { name: "Order Item", color: "Blue-200", icon: "ShoppingCart" });
    expect(result.file).toBe("order-item.json");
    expect(JSON.parse(await readFile(join(root, "types", "order-item.json"), "utf8"))).toEqual({
      name: "Order Item",
      color: "blue-200",
      icon: "ShoppingCart",
    });
  });

  it("stores category when provided, omits it when absent or empty", async () => {
    const r = await addArtifactType(root, { name: "UI Screen", color: "blue-100", icon: "Monitor", category: "UI" });
    expect(r.category).toBe("UI");
    expect(JSON.parse(await readFile(join(root, "types", "ui-screen.json"), "utf8")).category).toBe("UI");
    // empty / absent category -> omitted from file
    const r2 = await addArtifactType(root, { name: "Event", color: "orange-200", icon: "Zap", category: "" });
    expect(r2.category).toBeUndefined();
    expect(JSON.parse(await readFile(join(root, "types", "event.json"), "utf8")).category).toBeUndefined();
  });

  it("rejects a name that maps to an existing file and keeps the original", async () => {
    await addArtifactType(root, { name: "Order Item", color: "gray-100", icon: "Package" });
    await expect(
      addArtifactType(root, { name: "order-item", color: "gray-200", icon: "Box" }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect((await readdir(join(root, "types")))).toEqual(["order-item.json"]);
    expect(JSON.parse(await readFile(join(root, "types", "order-item.json"), "utf8")).color).toBe("gray-100");
  });

  it.each([
    [{ name: "", color: "gray-100", icon: "Box" }, /name/],
    [{ name: "A", color: "red", icon: "Box" }, /color/],
    [{ name: "A", color: "blue-30", icon: "Box" }, /color/],
    [{ name: "A", color: "gray-100", icon: "NotAnIcon" }, /icon/],
    [{ name: "A", color: "gray-100" }, /icon/],
  ])("rejects invalid input %j", async (input, message) => {
    const err = await addArtifactType(root, input).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CommandError);
    expect((err as CommandError).code).toBe("validation");
    expect((err as CommandError).message).toMatch(message);
  });

  it("does not create anything when validation fails", async () => {
    await addArtifactType(root, { name: "A", color: "nope", icon: "Box" }).catch(() => {});
    await expect(readdir(join(root, "types"))).rejects.toThrow();
  });
});
