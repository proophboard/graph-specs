import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifactType } from "./add-artifact-type.js";
import { listArtifactTypes } from "./list-artifact-types.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("listArtifactTypes", () => {
  it("is empty without a types directory", async () => {
    expect(await listArtifactTypes(root)).toEqual({ items: [] });
  });

  it("lists types sorted by name and skips non-type files", async () => {
    await addArtifactType(root, { name: "Surface", color: "green-200", icon: "Layout" });
    await addArtifactType(root, { name: "Component", color: "blue-200", icon: "Box" });
    await writeFile(join(root, "types", ".gitkeep"), "");
    await writeFile(join(root, "types", "broken.json"), "{ nope");
    await writeFile(join(root, "types", "partial.json"), '{"name":"Partial"}');
    expect(await listArtifactTypes(root)).toEqual({
      items: [
        { name: "Component", color: "blue-200", icon: "Box", file: "component.json" },
        { name: "Surface", color: "green-200", icon: "Layout", file: "surface.json" },
      ],
    });
  });
});
