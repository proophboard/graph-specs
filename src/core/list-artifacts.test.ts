import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifact } from "./add-artifact.js";
import { addArtifactType } from "./add-artifact-type.js";
import { ArtifactIndex } from "./artifact-index.js";
import { getArtifact } from "./get-artifact.js";
import { listArtifacts } from "./list-artifacts.js";

let root: string;
let index: ArtifactIndex;
const add = (name: string, type: string, content = "") => addArtifact(root, { name, type, content });
const rels = async (slug: string) => (await getArtifact(index, { slug })).relationships;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
  index = new ArtifactIndex(root);
  for (const [name, icon] of [["Surface", "Layout"], ["Component", "Box"], ["Event", "Zap"], ["Read Model", "Table"]] as const) {
    await addArtifactType(root, { name, color: "blue-500", icon });
  }
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("relationships", () => {
  it("outgoing links appear as incoming on the target", async () => {
    await add("Sidebar", "Component");
    await add("Overview Page", "Surface", '[Sidebar](/artifacts/component-sidebar "-> contains")');
    expect(await rels("surface-overview-page")).toEqual([
      { direction: "outgoing", label: "contains", slug: "component-sidebar", exists: true, definedBy: "surface-overview-page" },
    ]);
    expect(await rels("component-sidebar")).toEqual([
      { direction: "incoming", label: "contains", slug: "surface-overview-page", exists: true, definedBy: "surface-overview-page" },
    ]);
  });

  it("'<-' links reverse the edge", async () => {
    await add("Todo Added", "Event");
    await add("Todo Closed", "Event");
    await add(
      "Todolist",
      "Read Model",
      '- [Todo Added](/artifacts/event-todo-added "<- projects into")\n- [Todo Closed](/artifacts/event-todo-closed "<- projects into")',
    );
    expect((await rels("read-model-todolist")).map((r) => [r.direction, r.slug, r.label])).toEqual([
      ["incoming", "event-todo-added", "projects into"],
      ["incoming", "event-todo-closed", "projects into"],
    ]);
    expect(await rels("event-todo-added")).toEqual([
      { direction: "outgoing", label: "projects into", slug: "read-model-todolist", exists: true, definedBy: "read-model-todolist" },
    ]);
  });

  it("keeps dangling links with exists=false, drops self-links, collapses duplicates", async () => {
    await add("A", "Event", '[x](/artifacts/event-missing "-> r") [x](/artifacts/event-missing "-> r") [me](/artifacts/event-a "-> self")');
    expect(await rels("event-a")).toEqual([
      { direction: "outgoing", label: "r", slug: "event-missing", exists: false, definedBy: "event-a" },
    ]);
  });

  it("only the latest version counts", async () => {
    await add("Sidebar", "Component");
    await add("Page", "Surface", '[S](/artifacts/component-sidebar "-> contains")');
    await writeFile(join(root, "artifacts", "surface-page.v2.md"), '---\nname: "Page"\ntype: "Surface"\nversion: 2\n---\n\nno links\n');
    expect(await rels("component-sidebar")).toEqual([]);
    expect((await getArtifact(index, { slug: "surface-page" })).version).toBe(2);
  });
});

describe("cache", () => {
  it("picks up added, changed and deleted files without a watcher", async () => {
    await add("A", "Event");
    expect((await listArtifacts(index)).items).toHaveLength(1);

    await add("B", "Event");
    expect((await listArtifacts(index)).items).toHaveLength(2);

    const file = join(root, "artifacts", "event", "event-a.v1.md");
    await writeFile(file, '---\nname: "A"\ntype: "Event"\nversion: 1\n---\n\n[b](/artifacts/event-b "-> to")\n');
    await utimes(file, new Date(), new Date(Date.now() + 5000)); // make the change visible even on coarse mtimes
    expect(await rels("event-b")).toEqual([{ direction: "incoming", label: "to", slug: "event-a", exists: true, definedBy: "event-a" }]);

    await unlink(file);
    expect((await listArtifacts(index)).items.map((i) => i.slug)).toEqual(["event-b"]);
    expect(await rels("event-b")).toEqual([]);
  });

  it("does not re-read unchanged files", async () => {
    await add("A", "Event");
    await index.refresh();
    const before = index.get("event-a");
    await index.refresh();
    expect(index.get("event-a")).toBe(before);
  });

  it("skips validation within maxAgeMs", async () => {
    const cached = new ArtifactIndex(root, 60_000);
    await add("A", "Event");
    expect((await listArtifacts(cached)).items).toHaveLength(1);
    await add("B", "Event");
    expect((await listArtifacts(cached)).items).toHaveLength(1); // snapshot
    expect((await listArtifacts(index)).items).toHaveLength(2); // maxAgeMs 0 always validates
  });

  it("works without an artifacts directory", async () => {
    expect(await listArtifacts(index)).toEqual({ items: [], nextCursor: null });
  });
});

describe("listArtifacts", () => {
  beforeEach(async () => {
    for (const n of ["A", "B", "C", "D", "E"]) await add(`Item ${n}`, "Event", `Body ${n}`);
    await add("Main", "Surface");
  });

  it("pages with a keyset cursor and stays stable when items are added", async () => {
    const p1 = await listArtifacts(index, { limit: 2 });
    expect(p1.items.map((i) => i.slug)).toEqual(["event-item-a", "event-item-b"]);
    expect(p1.nextCursor).toBe("event-item-b");

    await add("Aaa", "Component"); // sorts before the cursor, must not shift the next page
    const p2 = await listArtifacts(index, { limit: 2, after: p1.nextCursor });
    expect(p2.items.map((i) => i.slug)).toEqual(["event-item-c", "event-item-d"]);

    const p3 = await listArtifacts(index, { limit: 2, after: p2.nextCursor });
    expect(p3.items.map((i) => i.slug)).toEqual(["event-item-e", "surface-main"]);
    expect(p3.nextCursor).toBeNull();
  });

  it("returns a null cursor when the result exactly fills the page", async () => {
    expect((await listArtifacts(index, { limit: 6 })).nextCursor).toBeNull();
  });

  it("filters by type and q", async () => {
    expect((await listArtifacts(index, { type: "surface" })).items.map((i) => i.slug)).toEqual(["surface-main"]);
    expect((await listArtifacts(index, { q: "ITEM c" })).items.map((i) => i.slug)).toEqual(["event-item-c"]);
    expect((await listArtifacts(index, { q: "surface-ma" })).items).toHaveLength(1);
  });

  it("includes content only on request", async () => {
    expect((await listArtifacts(index, { limit: 1 })).items[0]).not.toHaveProperty("content");
    expect((await listArtifacts(index, { limit: 1, includeContent: "true" })).items[0]?.content).toBe("Body A\n");
  });

  it.each([{ limit: 0 }, { limit: 501 }, { limit: "abc" }, { limit: 1.5 }, { includeContent: "yes" }, { after: 5 }])(
    "rejects invalid input %j",
    async (input) => {
      await expect(listArtifacts(index, input)).rejects.toMatchObject({ code: "validation" });
    },
  );
});

describe("getArtifact", () => {
  it("returns content, and not-found / validation errors", async () => {
    await add("A", "Event", "# Hello");
    expect(await getArtifact(index, { slug: "event-a" })).toMatchObject({ name: "A", type: "Event", content: "# Hello\n" });
    await expect(getArtifact(index, { slug: "nope" })).rejects.toMatchObject({ code: "not-found" });
    await expect(getArtifact(index, {})).rejects.toMatchObject({ code: "validation" });
  });
});

describe("tags in toSummary and listArtifacts", () => {
  it("tags field is populated from the markdown body", async () => {
    await add("My Feature", "Component", "This is #HotSpot work in #Milestone1");
    await index.refresh();
    const page = await listArtifacts(index, {});
    const item = page.items.find((a) => a.slug === "component-my-feature")!;
    expect(item.tags).toEqual(["HotSpot", "Milestone1"]);
  });

  it("tags field is empty when no hashtags present", async () => {
    await add("Plain", "Component", "No hashtags here");
    await index.refresh();
    const page = await listArtifacts(index, {});
    const item = page.items.find((a) => a.slug === "component-plain")!;
    expect(item.tags).toEqual([]);
  });

  it("filters by a single tag (case-insensitive)", async () => {
    await add("Alpha", "Component", "#HotSpot");
    await add("Beta", "Component", "#Milestone1");
    const page = await listArtifacts(index, { tags: "hotspot" });
    expect(page.items.map((a) => a.slug)).toEqual(["component-alpha"]);
  });

  it("filters by multiple tags (all must match)", async () => {
    await add("Both", "Component", "#HotSpot #Milestone1");
    await add("OnlyHot", "Component", "#HotSpot");
    const page = await listArtifacts(index, { tags: "HotSpot,Milestone1" });
    expect(page.items.map((a) => a.slug)).toEqual(["component-both"]);
  });

  it("accepts tags as an array", async () => {
    await add("Tagged", "Component", "#Alpha #Beta");
    await add("Single", "Component", "#Alpha");
    const page = await listArtifacts(index, { tags: ["alpha", "beta"] });
    expect(page.items.map((a) => a.slug)).toEqual(["component-tagged"]);
  });

  it("returns empty when no artifact matches all required tags", async () => {
    await add("NoneMatch", "Component", "#Alpha");
    const page = await listArtifacts(index, { tags: "Alpha,Beta" });
    expect(page.items).toHaveLength(0);
  });
});
