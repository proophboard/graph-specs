import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifact } from "./add-artifact.js";
import { addArtifactType } from "./add-artifact-type.js";
import { ArtifactIndex } from "./artifact-index.js";
import { getArtifact } from "./get-artifact.js";
import { listArtifacts } from "./list-artifacts.js";
import { renameArtifactType } from "./rename-artifact-type.js";

let root: string;
const read = (p: string) => readFile(join(root, p), "utf8");
const ls = async (d: string) => (await readdir(join(root, d))).sort();
const add = (name: string, type: string, content = "") => addArtifact(root, { name, type, content });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
  await addArtifactType(root, { name: "Component", color: "blue-200", icon: "Box" });
  await addArtifactType(root, { name: "Surface", color: "green-200", icon: "Layout" });
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("renameArtifactType", () => {
  beforeEach(async () => {
    await add("Sidebar", "Component", '[Header](/artifacts/component-header "-> next to")');
    await add("Header", "Component", '[Sidebar](/artifacts/component-sidebar "<- next to")');
    await add("Page", "Surface", '[Sidebar](/artifacts/component-sidebar "-> contains") [Header](/artifacts/component-header "-> contains")');
    await mkdir(join(root, "stories"), { recursive: true });
    await writeFile(join(root, "stories", "s.md"), "See [Sidebar](/artifacts/component-sidebar).\n");
  });

  it("renames the type file, all its artifacts and every link, keeping relationships intact", async () => {
    const result = await renameArtifactType(root, { name: "Component", newName: "UI Element" });
    expect(result).toMatchObject({
      oldType: "component",
      newType: "ui-element",
      name: "UI Element",
      typeFile: { from: "types/component.json", to: "types/ui-element.json" },
      movedArtifacts: [
        { oldSlug: "component-header", newSlug: "ui-element-header" },
        { oldSlug: "component-sidebar", newSlug: "ui-element-sidebar" },
      ],
      dryRun: false,
    });
    expect(result.updatedFiles).toEqual([
      "artifacts/surface/surface-page.v1.md",
      "artifacts/ui-element/ui-element-header.v1.md",
      "artifacts/ui-element/ui-element-sidebar.v1.md",
      "stories/s.md",
    ]);

    expect(await ls("types")).toEqual(["surface.json", "ui-element.json"]);
    expect(JSON.parse(await read("types/ui-element.json"))).toEqual({ name: "UI Element", color: "blue-200", icon: "Box" });
    expect(await ls("artifacts/ui-element")).toEqual(["ui-element-header.v1.md", "ui-element-sidebar.v1.md"]);
    expect(await ls("artifacts/surface")).toEqual(["surface-page.v1.md"]);
    expect(await read("artifacts/ui-element/ui-element-sidebar.v1.md")).toBe(
      '---\nname: "Sidebar"\ntype: "UI Element"\nversion: 1\n---\n\n[Header](/artifacts/ui-element-header "-> next to")\n',
    );
    // both artifacts of the type link to each other and move at the same time
    expect(await read("artifacts/ui-element/ui-element-header.v1.md")).toContain('[Sidebar](/artifacts/ui-element-sidebar "<- next to")');
    expect(await read("artifacts/surface/surface-page.v1.md")).toContain(
      '[Sidebar](/artifacts/ui-element-sidebar "-> contains") [Header](/artifacts/ui-element-header "-> contains")',
    );
    expect(await read("stories/s.md")).toBe("See [Sidebar](/artifacts/ui-element-sidebar).\n");

    const index = new ArtifactIndex(root);
    const page = await listArtifacts(index);
    expect(page.items.map((i) => `${i.slug}:${i.type}`)).toEqual([
      "surface-page:Surface",
      "ui-element-header:UI Element",
      "ui-element-sidebar:UI Element",
    ]);
    expect(page.items.flatMap((i) => i.relationships).every((r) => r.exists)).toBe(true);
    expect((await getArtifact(index, { slug: "ui-element-sidebar" })).relationships.map((r) => `${r.direction}:${r.label}:${r.slug}`)).toEqual([
      "incoming:contains:surface-page",
      "outgoing:next to:ui-element-header", // Sidebar -> Header, stated from both sides, collapsed to one edge
    ]);
  });

  it("dryRun reports the plan and writes nothing", async () => {
    const result = await renameArtifactType(root, { name: "component", newName: "UI Element", dryRun: true });
    expect(result.dryRun).toBe(true);
    expect(result.movedArtifacts).toHaveLength(2);
    expect(await ls("types")).toEqual(["component.json", "surface.json"]);
    expect(await ls("artifacts/component")).toContain("component-sidebar.v1.md");
  });

  it("renames all versions, but leaves history of other artifacts alone", async () => {
    await mkdir(join(root, "artifacts", "component"), { recursive: true });
    await writeFile(join(root, "artifacts", "component", "component-sidebar.v2.md"), '---\nname: "Sidebar"\ntype: "Component"\nversion: 2\n---\n\nv2\n');
    await mkdir(join(root, "artifacts", "surface"), { recursive: true });
    await writeFile(
      join(root, "artifacts", "surface", "surface-page.v2.md"),
      '---\nname: "Page"\ntype: "Surface"\nversion: 2\n---\n\n[Sidebar](/artifacts/component-sidebar)\n',
    );
    const history = await read("artifacts/surface/surface-page.v1.md");
    await renameArtifactType(root, { name: "Component", newName: "UI Element" });
    expect(await ls("artifacts/ui-element")).toEqual([
      "ui-element-header.v1.md",
      "ui-element-sidebar.v1.md",
      "ui-element-sidebar.v2.md",
    ]);
    expect(await ls("artifacts/surface")).toEqual([
      "surface-page.v1.md",
      "surface-page.v2.md",
    ]);
    expect(await read("artifacts/ui-element/ui-element-sidebar.v2.md")).toContain('type: "UI Element"');
    expect(await read("artifacts/surface/surface-page.v1.md")).toBe(history);
    expect(await read("artifacts/surface/surface-page.v2.md")).toContain("/artifacts/ui-element-sidebar");
  });

  it("a spelling change with the same kebab-case keeps file names and slugs", async () => {
    const result = await renameArtifactType(root, { name: "Component", newName: "COMPONENT" });
    expect(result).toMatchObject({ oldType: "component", newType: "component", movedArtifacts: [], renamedFiles: [] });
    expect(await ls("types")).toEqual(["component.json", "surface.json"]);
    expect(JSON.parse(await read("types/component.json")).name).toBe("COMPONENT");
    expect(await ls("artifacts/component")).toContain("component-sidebar.v1.md");
    expect(await read("artifacts/component/component-sidebar.v1.md")).toContain('type: "COMPONENT"');
    expect(await read("artifacts/surface/surface-page.v1.md")).toContain("/artifacts/component-sidebar");
  });

  it("works for a type without artifacts", async () => {
    await addArtifactType(root, { name: "Unused", color: "gray-200", icon: "Box" });
    const result = await renameArtifactType(root, { name: "Unused", newName: "Spare" });
    expect(result).toMatchObject({ movedArtifacts: [], renamedFiles: [], updatedFiles: [] });
    expect(await ls("types")).toEqual(["component.json", "spare.json", "surface.json"]);
  });

  it("rejects conflicts without changing anything", async () => {
    await add("Spare", "Surface");
    await add("Sidebar", "Surface"); // would collide with ... nothing yet
    const snapshot = [await ls("types"), await ls("artifacts"), await read("stories/s.md")];

    // type name taken
    await expect(renameArtifactType(root, { name: "Component", newName: "surface" })).rejects.toMatchObject({ code: "conflict" });
    // slug taken: rename Component -> Surface-like prefix that already has "Sidebar"
    await addArtifactType(root, { name: "Surface Extra", color: "gray-200", icon: "Box" });
    await add("Sidebar", "Surface Extra");
    await expect(renameArtifactType(root, { name: "Component", newName: "Surface Extra" })).rejects.toMatchObject({ code: "conflict" });
    await rm(join(root, "types", "surface-extra.json"));
    await rm(join(root, "artifacts", "surface-extra", "surface-extra-sidebar.v1.md"));
    expect([await ls("types"), await ls("artifacts/component"), await ls("artifacts/surface"), await read("stories/s.md")]).toEqual([
      snapshot[0],
      ["component-header.v1.md", "component-sidebar.v1.md"],
      ["surface-page.v1.md", "surface-sidebar.v1.md", "surface-spare.v1.md"],
      snapshot[2]
    ]);
  });

  it("rejects an artifact slug collision with an existing artifact of the new prefix", async () => {
    // "Ui" type + name "Element Header" would produce the same slug as type "UI Element" + name "Header"
    await addArtifactType(root, { name: "Ui", color: "gray-200", icon: "Box" });
    await add("Element Header", "Ui");
    await expect(renameArtifactType(root, { name: "Component", newName: "UI Element" })).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("ui-element-header"),
    });
    expect(await ls("types")).toEqual(["component.json", "surface.json", "ui.json"]);
    expect(await ls("artifacts/component")).toContain("component-header.v1.md");
  });

  it("rejects unknown types, no-ops and bad input", async () => {
    await expect(renameArtifactType(root, { name: "Nope", newName: "X" })).rejects.toMatchObject({ code: "not-found" });
    await expect(renameArtifactType(root, { name: "Component", newName: "Component" })).rejects.toMatchObject({ code: "validation" });
    await expect(renameArtifactType(root, { name: "Component", newName: "!!!" })).rejects.toMatchObject({ code: "validation" });
    await expect(renameArtifactType(root, { newName: "X" })).rejects.toMatchObject({ code: "validation" });
    await expect(renameArtifactType(root, { name: "Component", newName: "X", color: "gray-1" } as never)).rejects.toMatchObject({ code: "validation" });
  });
});
