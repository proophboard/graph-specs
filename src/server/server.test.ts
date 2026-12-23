import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer, type RunningServer } from "./server.js";

let root: string;
let running: RunningServer;
const post = (body: string, contentType = "application/json") =>
  fetch(`http://127.0.0.1:${running.port}/api/commands/add-artifact-type`, {
    method: "POST",
    headers: { "content-type": contentType },
    body,
  });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "gs-"));
  await mkdir(join(root, "types"));
  running = await startServer({ root, port: 0, webDir: root });
});
afterEach(async () => {
  await running.close();
  await rm(root, { recursive: true });
});

describe("POST /api/commands/add-artifact-type", () => {
  const valid = { name: "Order", color: "red-200", icon: "Package" };

  it("creates the type, then reports a conflict", async () => {
    const created = await post(JSON.stringify(valid));
    expect(created.status).toBe(201);
    expect(JSON.parse(await readFile(join(root, "types", "order.json"), "utf8"))).toEqual(valid);
    expect((await post(JSON.stringify(valid))).status).toBe(409);
  });

  it("maps bad input to 400/415", async () => {
    expect((await post(JSON.stringify({ ...valid, color: "red" }))).status).toBe(400);
    expect((await post("{nope")).status).toBe(400);
    expect((await post(JSON.stringify(valid), "text/plain")).status).toBe(415);
  });
});

describe("POST /api/commands/update-artifact-type", () => {
  const update = (body: unknown) =>
    fetch(`http://127.0.0.1:${running.port}/api/commands/update-artifact-type`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("updates color/icon, 404 for unknown, 400 for name change", async () => {
    await post(JSON.stringify({ name: "Order", color: "red-200", icon: "Package" }));
    expect((await update({ name: "Order", color: "green-200" })).status).toBe(200);
    expect(JSON.parse(await readFile(join(root, "types", "order.json"), "utf8"))).toEqual({
      name: "Order",
      color: "green-200",
      icon: "Package",
    });
    expect((await update({ name: "Nope", color: "green-200" })).status).toBe(404);
    expect((await update({ name: "Order", newName: "X" })).status).toBe(400);
  });
});

describe("POST /api/commands/add-artifact", () => {
  const add = (body: unknown) =>
    fetch(`http://127.0.0.1:${running.port}/api/commands/add-artifact`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("creates v1, rejects duplicates (409) and unknown types (400)", async () => {
    await post(JSON.stringify({ name: "Entity", color: "red-200", icon: "Box" }));
    const created = await add({ name: "Order", type: "Entity", content: "Hello" });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ slug: "entity-order", version: 1, file: "artifacts/entity/entity-order.v1.md" });
    expect(await readFile(join(root, "artifacts", "entity", "entity-order.v1.md"), "utf8")).toContain("Hello");
    expect((await add({ name: "order", type: "Entity" })).status).toBe(409);
    expect((await add({ name: "Other", type: "Nope" })).status).toBe(400);
  });
});

describe("GET /api/artifacts", () => {
  const get = (path: string) => fetch(`http://127.0.0.1:${running.port}${path}`);
  const add = (body: unknown) =>
    fetch(`http://127.0.0.1:${running.port}/api/commands/add-artifact`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("pages, returns relationships, and maps errors", async () => {
    await post(JSON.stringify({ name: "Entity", color: "red-200", icon: "Box" }));
    await add({ name: "B", type: "Entity" });
    await add({ name: "A", type: "Entity", content: '[b](/artifacts/entity-b "-> knows")' });

    const page = await (await get("/api/artifacts?limit=1")).json();
    expect(page.items.map((i: { slug: string }) => i.slug)).toEqual(["entity-a"]);
    expect(page.nextCursor).toBe("entity-a");
    expect(page.items[0].relationships).toEqual([
      { direction: "outgoing", label: "knows", slug: "entity-b", exists: true, definedBy: "entity-a" },
    ]);

    const next = await (await get(`/api/artifacts?limit=1&after=${page.nextCursor}`)).json();
    expect(next.items[0].relationships[0]).toMatchObject({ direction: "incoming", slug: "entity-a" });
    expect(next.nextCursor).toBeNull();

    const one = await (await get("/api/artifacts/entity-a")).json();
    expect(one.content).toContain("entity-b");
    expect((await get("/api/artifacts/nope")).status).toBe(404);
    expect((await get("/api/artifacts?limit=0")).status).toBe(400);
  });
});

describe("move commands over HTTP", () => {
  const cmd = (name: string, body: unknown) =>
    fetch(`http://127.0.0.1:${running.port}/api/commands/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("renames, changes type, and maps errors", async () => {
    for (const t of ["Entity", "Event"]) await post(JSON.stringify({ name: t, color: "red-200", icon: "Box" }));
    await cmd("add-artifact", { name: "B", type: "Entity" });
    await cmd("add-artifact", { name: "A", type: "Entity", content: "[b](/artifacts/entity-b)" });

    const dry = await cmd("rename-artifact", { slug: "entity-b", name: "C", dryRun: true });
    expect(dry.status).toBe(200);
    expect((await readFile(join(root, "artifacts", "entity", "entity-a.v1.md"), "utf8"))).toContain("entity-b");

    const renamed = await cmd("rename-artifact", { slug: "entity-b", name: "C" });
    expect(await renamed.json()).toMatchObject({ newSlug: "entity-c", dryRun: false });
    expect(await readFile(join(root, "artifacts", "entity", "entity-a.v1.md"), "utf8")).toContain("[b](/artifacts/entity-c)") // text differs from the old name "B", so it is kept;

    const changed = await cmd("change-artifact-type", { slug: "entity-c", type: "Event" });
    expect(await changed.json()).toMatchObject({ newSlug: "event-c", type: "Event" });
    expect(await readFile(join(root, "artifacts", "entity", "entity-a.v1.md"), "utf8")).toContain("/artifacts/event-c");

    const edited = await cmd("change-artifact-markdown", { slug: "entity-a", content: "no links now" });
    expect(edited.status).toBe(200);
    const after = await (await fetch(`http://127.0.0.1:${running.port}/api/artifacts/event-c`)).json();
    expect(after.relationships).toEqual([]);

    expect((await cmd("rename-artifact", { slug: "nope", name: "X" })).status).toBe(404);
    expect((await cmd("rename-artifact", { slug: "entity-a", name: "A" })).status).toBe(400);
    expect((await cmd("change-artifact-type", { slug: "entity-a", type: "Nope" })).status).toBe(400);
  });
});

describe("POST /api/commands/delete-artifact", () => {
  const cmd = (name: string, body: unknown) =>
    fetch(`http://127.0.0.1:${running.port}/api/commands/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("dry-runs, refuses linked artifacts (409) and deletes free ones", async () => {
    await post(JSON.stringify({ name: "Entity", color: "red-200", icon: "Box" }));
    await cmd("add-artifact", { name: "B", type: "Entity" });
    await cmd("add-artifact", { name: "A", type: "Entity", content: "[b](/artifacts/entity-b)" });

    const dry = await (await cmd("delete-artifact", { slug: "entity-b", dryRun: true })).json();
    expect(dry).toMatchObject({ deletable: false, deleted: false });
    expect((await cmd("delete-artifact", { slug: "entity-b" })).status).toBe(409);
    await cmd("change-artifact-markdown", { slug: "entity-a", content: "" });
    expect(await (await cmd("delete-artifact", { slug: "entity-b" })).json()).toMatchObject({ deleted: true });
    expect((await cmd("delete-artifact", { slug: "entity-b" })).status).toBe(404);
  });
});

describe("POST /api/commands/delete-artifact-type", () => {
  const cmd = (name: string, body: unknown) =>
    fetch(`http://127.0.0.1:${running.port}/api/commands/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("refuses used types (409) and deletes unused ones", async () => {
    await post(JSON.stringify({ name: "Entity", color: "red-200", icon: "Box" }));
    await cmd("add-artifact", { name: "A", type: "Entity" });
    expect(await (await cmd("delete-artifact-type", { name: "Entity", dryRun: true })).json()).toMatchObject({
      deletable: false,
      artifacts: ["entity-a"],
    });
    expect((await cmd("delete-artifact-type", { name: "Entity" })).status).toBe(409);
    await cmd("delete-artifact", { slug: "entity-a" });
    expect(await (await cmd("delete-artifact-type", { name: "Entity" })).json()).toMatchObject({ deleted: true });
    expect((await cmd("delete-artifact-type", { name: "Entity" })).status).toBe(404);
  });
});

describe("POST /api/commands/rename-artifact-type", () => {
  const cmd = (name: string, body: unknown) =>
    fetch(`http://127.0.0.1:${running.port}/api/commands/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("renames the type, moves its artifacts, and maps errors", async () => {
    await post(JSON.stringify({ name: "Entity", color: "red-200", icon: "Box" }));
    await post(JSON.stringify({ name: "Event", color: "green-200", icon: "Zap" }));
    await cmd("add-artifact", { name: "B", type: "Entity" });
    await cmd("add-artifact", { name: "A", type: "Event", content: "[b](/artifacts/entity-b)" });

    const dry = await (await cmd("rename-artifact-type", { name: "Entity", newName: "Thing", dryRun: true })).json();
    expect(dry.movedArtifacts).toEqual([{ oldSlug: "entity-b", newSlug: "thing-b" }]);
    expect(await readFile(join(root, "artifacts", "event", "event-a.v1.md"), "utf8")).toContain("entity-b");

    const done = await cmd("rename-artifact-type", { name: "Entity", newName: "Thing" });
    expect(done.status).toBe(200);
    expect(await readFile(join(root, "artifacts", "event", "event-a.v1.md"), "utf8")).toContain("/artifacts/thing-b");
    expect((await fetch(`http://127.0.0.1:${running.port}/api/artifacts/thing-b`)).status).toBe(200);

    expect((await cmd("rename-artifact-type", { name: "Nope", newName: "X" })).status).toBe(404);
    expect((await cmd("rename-artifact-type", { name: "Thing", newName: "event" })).status).toBe(409);
    expect((await cmd("rename-artifact-type", { name: "Thing" })).status).toBe(400);
  });
});

describe("GET /api/types", () => {
  it("lists types", async () => {
    await post(JSON.stringify({ name: "Entity", color: "red-200", icon: "Box" }));
    const res = await fetch(`http://127.0.0.1:${running.port}/api/types`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [{ name: "Entity", color: "red-200", icon: "Box", file: "entity.json" }] });
  });
});
