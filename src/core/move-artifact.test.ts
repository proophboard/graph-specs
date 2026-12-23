import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifact } from "./add-artifact.js";
import { addArtifactType } from "./add-artifact-type.js";
import { ArtifactIndex } from "./artifact-index.js";
import { changeArtifactType } from "./change-artifact-type.js";
import { getArtifact } from "./get-artifact.js";
import { rewriteArtifactLinks, updateFrontmatter } from "./markdown.js";
import { renameArtifact } from "./rename-artifact.js";

let root: string;
const read = (p: string) => readFile(join(root, p), "utf8");
const ls = async (d: string) => (await readdir(join(root, d))).sort();
const add = (name: string, type: string, content = "") => addArtifact(root, { name, type, content });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
  for (const [name, icon] of [["Surface", "Layout"], ["Component", "Box"], ["Widget", "Puzzle"]] as const) {
    await addArtifactType(root, { name, color: "blue-200", icon });
  }
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("markdown helpers", () => {
  it("rewrites only real links and keeps everything else byte-for-byte", () => {
    const md = [
      "Intro [Sidebar](/artifacts/component-sidebar \"-> contains\") and [nav](/artifacts/component-sidebar).",
      "`[Sidebar](/artifacts/component-sidebar)`",
      "```",
      "[Sidebar](/artifacts/component-sidebar)",
      "```",
      "[Other](/artifacts/component-other 'x')",
      "![img](/artifacts/component-sidebar)",
    ].join("\n");
    const out = rewriteArtifactLinks(md, (l) =>
      l.slug === "component-sidebar" ? { slug: "widget-nav", text: l.text === "Sidebar" ? "Nav" : l.text } : null,
    );
    expect(out.changed).toBe(2);
    expect(out.markdown).toBe(
      md
        .replace('[Sidebar](/artifacts/component-sidebar "-> contains")', '[Nav](/artifacts/widget-nav "-> contains")')
        .replace("[nav](/artifacts/component-sidebar).", "[nav](/artifacts/widget-nav)."),
    );
  });

  it("does not touch frontmatter", () => {
    const md = '---\nname: "[x](/artifacts/a-b)"\n---\n[x](/artifacts/a-b)\n';
    expect(rewriteArtifactLinks(md, () => ({ slug: "c-d", text: "x" })).markdown).toBe(
      '---\nname: "[x](/artifacts/a-b)"\n---\n[x](/artifacts/c-d)\n',
    );
  });

  it("updateFrontmatter replaces and adds keys, keeps other lines", () => {
    expect(updateFrontmatter('---\nname: "A"\nextra: keep\nversion: 3\n---\nbody', { name: 'B "q"', type: "T" }, 3)).toBe(
      '---\nname: "B \\"q\\""\nextra: keep\nversion: 3\ntype: "T"\n---\nbody',
    );
    expect(updateFrontmatter("plain", { name: "A", type: "T" }, 2)).toBe(
      '---\nname: "A"\ntype: "T"\nversion: 2\n---\n\nplain',
    );
  });
});

describe("renameArtifact", () => {
  beforeEach(async () => {
    await add("Sidebar", "Component", "# Sidebar");
    await add("Overview Page", "Surface", '[Sidebar](/artifacts/component-sidebar "-> contains") and [the nav](/artifacts/component-sidebar)');
    await add("Todolist", "Widget", '- [Sidebar](/artifacts/component-sidebar "<- shown in")');
    await mkdir(join(root, "stories"), { recursive: true });
    await writeFile(join(root, "stories", "s.md"), "See [Sidebar](/artifacts/component-sidebar).\n");
  });

  it("renames the file, updates frontmatter and all links, and keeps relationships intact", async () => {
    const result = await renameArtifact(root, { slug: "component-sidebar", name: "Side Nav" });
    expect(result).toMatchObject({
      oldSlug: "component-sidebar",
      newSlug: "component-side-nav",
      name: "Side Nav",
      type: "Component",
      renamedFiles: [{ from: "artifacts/component/component-sidebar.v1.md", to: "artifacts/component/component-side-nav.v1.md" }],
      updatedFiles: [
        "artifacts/component/component-side-nav.v1.md",
        "artifacts/surface/surface-overview-page.v1.md",
        "artifacts/widget/widget-todolist.v1.md",
        "stories/s.md",
      ],
      dryRun: false,
    });
    expect(await ls("artifacts/component")).toEqual(["component-side-nav.v1.md"]);
    expect(await ls("artifacts/surface")).toEqual(["surface-overview-page.v1.md"]);
    expect(await ls("artifacts/widget")).toEqual(["widget-todolist.v1.md"]);
    expect(await read("artifacts/component/component-side-nav.v1.md")).toBe('---\nname: "Side Nav"\ntype: "Component"\nversion: 1\n---\n\n# Sidebar\n');
    expect(await read("artifacts/surface/surface-overview-page.v1.md")).toContain(
      '[Side Nav](/artifacts/component-side-nav "-> contains") and [the nav](/artifacts/component-side-nav)',
    );
    expect(await read("artifacts/widget/widget-todolist.v1.md")).toContain('[Side Nav](/artifacts/component-side-nav "<- shown in")');
    expect(await read("stories/s.md")).toBe("See [Side Nav](/artifacts/component-side-nav).\n");

    const index = new ArtifactIndex(root);
    const moved = await getArtifact(index, { slug: "component-side-nav" });
    expect(moved.relationships.map((r) => `${r.direction}:${r.label}:${r.slug}:${r.exists}`).sort()).toEqual([
      "incoming::surface-overview-page:true", // the untitled [the nav] link
      "incoming:contains:surface-overview-page:true",
      "outgoing:shown in:widget-todolist:true",
    ].sort());
    await expect(getArtifact(index, { slug: "component-sidebar" })).rejects.toMatchObject({ code: "not-found" });
  });

  it("dryRun reports the plan and writes nothing", async () => {
    const before = await read("artifacts/surface/surface-overview-page.v1.md");
    const result = await renameArtifact(root, { slug: "component-sidebar", name: "Side Nav", dryRun: true });
    expect(result.dryRun).toBe(true);
    expect(result.updatedFiles).toHaveLength(4);
    expect(await ls("artifacts/component")).toContain("component-sidebar.v1.md");
    expect(await read("artifacts/surface/surface-overview-page.v1.md")).toBe(before);
  });

  it("a case-only rename keeps the slug and only updates the name", async () => {
    const result = await renameArtifact(root, { slug: "component-sidebar", name: "SIDEBAR" });
    expect(result).toMatchObject({ newSlug: "component-sidebar", renamedFiles: [] });
    expect(await read("artifacts/component/component-sidebar.v1.md")).toContain('name: "SIDEBAR"');
    expect(await read("artifacts/surface/surface-overview-page.v1.md")).toContain("[SIDEBAR](/artifacts/component-sidebar");
  });

  it("renames all versions, updates their frontmatter, and leaves history of other artifacts alone", async () => {
    await mkdir(join(root, "artifacts", "component"), { recursive: true });
    await writeFile(join(root, "artifacts", "component", "component-sidebar.v2.md"), '---\nname: "Sidebar"\ntype: "Component"\nversion: 2\n---\n\nv2\n');
    await mkdir(join(root, "artifacts", "surface"), { recursive: true });
    await writeFile(
      join(root, "artifacts", "surface", "surface-overview-page.v2.md"),
      '---\nname: "Overview Page"\ntype: "Surface"\nversion: 2\n---\n\n[Sidebar](/artifacts/component-sidebar)\n',
    );
    const v1 = await read("artifacts/surface/surface-overview-page.v1.md"); // now history
    await renameArtifact(root, { slug: "component-sidebar", name: "Side Nav" });
    expect(await ls("artifacts/component")).toEqual([
      "component-side-nav.v1.md",
      "component-side-nav.v2.md",
    ]);
    expect(await ls("artifacts/surface")).toEqual([
      "surface-overview-page.v1.md",
      "surface-overview-page.v2.md",
    ]);
    expect(await read("artifacts/component/component-side-nav.v2.md")).toBe('---\nname: "Side Nav"\ntype: "Component"\nversion: 2\n---\n\nv2\n');
    expect(await read("artifacts/surface/surface-overview-page.v1.md")).toBe(v1);
    expect(await read("artifacts/surface/surface-overview-page.v2.md")).toContain("[Side Nav](/artifacts/component-side-nav)");
  });

  it("rewrites self links and ignores links in code", async () => {
    await mkdir(join(root, "artifacts", "component"), { recursive: true });
    await writeFile(
      join(root, "artifacts", "component", "component-sidebar.v1.md"),
      '---\nname: "Sidebar"\ntype: "Component"\nversion: 1\n---\n\n[me](/artifacts/component-sidebar)\n`[Sidebar](/artifacts/component-sidebar)`\n',
    );
    await renameArtifact(root, { slug: "component-sidebar", name: "Nav" });
    expect(await read("artifacts/component/component-nav.v1.md")).toContain("[me](/artifacts/component-nav)\n`[Sidebar](/artifacts/component-sidebar)`");
  });

  it("rejects conflicts, unknown artifacts, no-ops and bad input without changing anything", async () => {
    await add("Nav", "Component");
    const snapshot = [await ls("artifacts"), await read("stories/s.md")];
    await expect(renameArtifact(root, { slug: "component-sidebar", name: "nav" })).rejects.toMatchObject({ code: "conflict" });
    await expect(renameArtifact(root, { slug: "nope", name: "X" })).rejects.toMatchObject({ code: "not-found" });
    await expect(renameArtifact(root, { slug: "component-sidebar", name: "Sidebar" })).rejects.toMatchObject({ code: "validation" });
    await expect(renameArtifact(root, { slug: "component-sidebar", name: "!!!" })).rejects.toMatchObject({ code: "validation" });
    await expect(renameArtifact(root, { slug: "component-sidebar", name: "X", type: "Widget" } as never)).rejects.toMatchObject({ code: "validation" });
    await expect(renameArtifact(root, { name: "X" })).rejects.toMatchObject({ code: "validation" });
    expect([await ls("artifacts/component"), await read("stories/s.md")]).toEqual([
      ["component-nav.v1.md", "component-sidebar.v1.md"],
      snapshot[1]
    ]);
  });
});

describe("changeArtifactType", () => {
  it("changes type and slug and rewrites links", async () => {
    await add("Sidebar", "Component");
    await add("Page", "Surface", '[Sidebar](/artifacts/component-sidebar "-> contains")');
    const result = await changeArtifactType(root, { slug: "component-sidebar", type: "widget" });
    expect(result).toMatchObject({ newSlug: "widget-sidebar", type: "Widget", name: "Sidebar" });
    expect(await read("artifacts/widget/widget-sidebar.v1.md")).toContain('type: "Widget"');
    expect(await read("artifacts/surface/surface-page.v1.md")).toContain('[Sidebar](/artifacts/widget-sidebar "-> contains")');
    expect(await ls("artifacts/widget")).toContain("widget-sidebar.v1.md");
    expect(await ls("artifacts/component")).not.toContain("component-sidebar.v1.md");
  });

  it("rejects unknown type, same type and slug conflicts", async () => {
    await add("Sidebar", "Component");
    await add("Sidebar", "Widget");
    await expect(changeArtifactType(root, { slug: "component-sidebar", type: "Nope" })).rejects.toMatchObject({ code: "validation" });
    await expect(changeArtifactType(root, { slug: "component-sidebar", type: "component" })).rejects.toMatchObject({ code: "validation" });
    await expect(changeArtifactType(root, { slug: "component-sidebar", type: "Widget" })).rejects.toMatchObject({ code: "conflict" });
    await expect(changeArtifactType(root, { slug: "component-sidebar" })).rejects.toMatchObject({ code: "validation" });
  });
});
