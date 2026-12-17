import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addArtifact } from "./add-artifact.js";
import { addArtifactType } from "./add-artifact-type.js";
import { ArtifactIndex } from "./artifact-index.js";
import { changeArtifactMarkdown } from "./change-artifact-markdown.js";
import { getArtifact } from "./get-artifact.js";

let root: string;
const read = (f: string) => readFile(join(root, "artifacts", f), "utf8");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
  await addArtifactType(root, { name: "Entity", color: "#3b82f6", icon: "Box" });
  await addArtifact(root, { name: "A", type: "Entity", content: "old" });
  await addArtifact(root, { name: "B", type: "Entity" });
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

describe("changeArtifactMarkdown", () => {
  it("replaces the body, keeps frontmatter, and the next query sees the new relationships", async () => {
    const index = new ArtifactIndex(root);
    expect((await getArtifact(index, { slug: "entity-b" })).relationships).toEqual([]);

    const result = await changeArtifactMarkdown(root, { slug: "entity-a", content: '# New\n\n[b](/artifacts/entity-b "-> knows")\n\n' });
    expect(result).toEqual({ name: "A", slug: "entity-a", type: "Entity", version: 1, file: "entity-a.v1.md" });
    expect(await read("entity-a.v1.md")).toBe(
      '---\nname: "A"\ntype: "Entity"\nversion: 1\n---\n\n# New\n\n[b](/artifacts/entity-b "-> knows")\n',
    );
    expect((await getArtifact(index, { slug: "entity-b" })).relationships).toEqual([
      { direction: "incoming", label: "knows", slug: "entity-a", exists: true },
    ]);
    expect((await getArtifact(index, { slug: "entity-a" })).content).toBe('# New\n\n[b](/artifacts/entity-b "-> knows")\n');
  });

  it("is noticed by the cache even if size and mtime are unchanged (new inode)", async () => {
    const path = join(root, "artifacts", "entity-a.v1.md");
    const pinned = new Date("2026-01-01T00:00:00Z"); // whole second: no sub-millisecond precision to lose
    await changeArtifactMarkdown(root, { slug: "entity-a", content: '[b](/artifacts/entity-b "-> aa")' });
    await utimes(path, pinned, pinned);
    const index = new ArtifactIndex(root);
    expect((await getArtifact(index, { slug: "entity-b" })).relationships[0]?.label).toBe("aa");

    await changeArtifactMarkdown(root, { slug: "entity-a", content: '[b](/artifacts/entity-b "-> bb")' }); // same size
    await utimes(path, pinned, pinned); // same mtime too
    expect((await getArtifact(index, { slug: "entity-b" })).relationships[0]?.label).toBe("bb");
  });

  it("clears the body with an empty string and only touches the latest version", async () => {
    await writeFile(join(root, "artifacts", "entity-a.v2.md"), '---\nname: "A"\ntype: "Entity"\nversion: 2\n---\n\nv2\n');
    const v1 = await read("entity-a.v1.md");
    await changeArtifactMarkdown(root, { slug: "entity-a", content: "" });
    expect(await read("entity-a.v2.md")).toBe('---\nname: "A"\ntype: "Entity"\nversion: 2\n---\n');
    expect(await read("entity-a.v1.md")).toBe(v1);
    expect((await readdir(join(root, "artifacts"))).some((f) => f.endsWith(".tmp"))).toBe(false);
  });

  it("rejects unknown artifacts and invalid input", async () => {
    await expect(changeArtifactMarkdown(root, { slug: "nope", content: "x" })).rejects.toMatchObject({ code: "not-found" });
    await expect(changeArtifactMarkdown(root, { content: "x" })).rejects.toMatchObject({ code: "validation" });
    await expect(changeArtifactMarkdown(root, { slug: "entity-a" })).rejects.toMatchObject({ code: "validation" });
    expect(await read("entity-a.v1.md")).toContain("old");
  });
});
