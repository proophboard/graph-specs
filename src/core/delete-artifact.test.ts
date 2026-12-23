import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifact } from "./add-artifact.js";
import { addArtifactType } from "./add-artifact-type.js";
import { changeArtifactMarkdown } from "./change-artifact-markdown.js";
import { deleteArtifact } from "./delete-artifact.js";

let root: string;
const ls = async (dir = join(root, "artifacts")): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const e of entries) {
    if (e.isDirectory()) results.push(...(await ls(join(dir, e.name))));
    else results.push(e.name);
  }
  return results.sort();
};
const add = (name: string, content = "") => addArtifact(root, { name, type: "Entity", content });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
  await addArtifactType(root, { name: "Entity", color: "blue-200", icon: "Box" });
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("deleteArtifact", () => {
  it("deletes all versions of an artifact without relationships", async () => {
    await add("A");
    await add("B");
    await mkdir(join(root, "artifacts", "entity"), { recursive: true });
    await writeFile(join(root, "artifacts", "entity", "entity-a.v2.md"), '---\nname: "A"\ntype: "Entity"\nversion: 2\n---\n');
    const dry = await deleteArtifact(root, { slug: "entity-a", dryRun: true });
    expect(dry).toEqual({
      slug: "entity-a",
      deletable: true,
      deleted: false,
      dryRun: true,
      files: ["artifacts/entity/entity-a.v1.md", "artifacts/entity/entity-a.v2.md"],
      relationships: [],
      looseReferences: [],
    });
    expect(await ls()).toHaveLength(3);

    expect(await deleteArtifact(root, { slug: "entity-a" })).toMatchObject({ deletable: true, deleted: true, dryRun: false });
    expect(await ls()).toEqual(["entity-b.v1.md"]);
  });

  it("is blocked by an incoming relationship, and dryRun reports it", async () => {
    await add("B");
    await add("A", '[b](/artifacts/entity-b "-> knows")');
    const dry = await deleteArtifact(root, { slug: "entity-b", dryRun: true });
    expect(dry).toMatchObject({
      deletable: false,
      deleted: false,
      relationships: [{ direction: "incoming", label: "knows", slug: "entity-a", exists: true, definedBy: "entity-a" }],
    });
    await expect(deleteArtifact(root, { slug: "entity-b" })).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("entity-a"),
    });
    expect(await ls()).toEqual(["entity-a.v1.md", "entity-b.v1.md"]);
  });

  it("is not blocked by own outgoing relationships, incl. '<-' links", async () => {
    await add("B");
    await add("A", '[b](/artifacts/entity-b "<- feeds")');
    // The link is in A's own file, so deleting A is allowed even though the edge points to entity-b.
    expect((await deleteArtifact(root, { slug: "entity-a" })).deleted).toBe(true);
    // B survives; the relationship is gone with A's file.
    expect(await ls()).toEqual(["entity-b.v1.md"]);
  });

  it("is not blocked by own standard outgoing relationships", async () => {
    await add("B");
    await add("A", "[b](/artifacts/entity-b)");
    // A links to B — that link is defined in A's own file, so it must not block A's deletion.
    expect((await deleteArtifact(root, { slug: "entity-a" })).deleted).toBe(true);
    expect(await ls()).toEqual(["entity-b.v1.md"]);
  });

  it("works after the links were removed", async () => {
    await add("B");
    await add("A", "[b](/artifacts/entity-b)");
    await changeArtifactMarkdown(root, { slug: "entity-a", content: "no links" });
    expect((await deleteArtifact(root, { slug: "entity-b" })).deleted).toBe(true);
  });

  it("is not blocked by dangling links, and ignores self-links", async () => {
    await add("A", "[gone](/artifacts/entity-gone) [me](/artifacts/entity-a)");
    expect(await deleteArtifact(root, { slug: "entity-a" })).toMatchObject({ deleted: true, relationships: [] });
  });

  it("only the latest version of other artifacts counts as relationship; other references are reported", async () => {
    await add("B");
    await add("A", "[b](/artifacts/entity-b)");
    await mkdir(join(root, "artifacts", "entity"), { recursive: true });
    await writeFile(join(root, "artifacts", "entity", "entity-a.v2.md"), '---\nname: "A"\ntype: "Entity"\nversion: 2\n---\n\nunlinked\n');
    await mkdir(join(root, "stories"));
    await writeFile(join(root, "stories", "s.md"), "See [B](/artifacts/entity-b).\n");
    const result = await deleteArtifact(root, { slug: "entity-b" });
    expect(result).toMatchObject({ deleted: true, relationships: [] });
    expect(result.looseReferences).toEqual(["artifacts/entity/entity-a.v1.md", "stories/s.md"]);
  });

  it("rejects unknown artifacts, bad input and unknown fields", async () => {
    await expect(deleteArtifact(root, { slug: "nope" })).rejects.toMatchObject({ code: "not-found" });
    await expect(deleteArtifact(root, {})).rejects.toMatchObject({ code: "validation" });
    await expect(deleteArtifact(root, { slug: "x", dryRun: "maybe" })).rejects.toMatchObject({ code: "validation" });
    await expect(deleteArtifact(root, { slug: "x", force: true } as never)).rejects.toMatchObject({ code: "validation" });
  });
});
