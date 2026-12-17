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
  const valid = { name: "Order", color: "#ff0000", icon: "Package" };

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
    await post(JSON.stringify({ name: "Order", color: "#ff0000", icon: "Package" }));
    expect((await update({ name: "Order", color: "#00ff00" })).status).toBe(200);
    expect(JSON.parse(await readFile(join(root, "types", "order.json"), "utf8"))).toEqual({
      name: "Order",
      color: "#00ff00",
      icon: "Package",
    });
    expect((await update({ name: "Nope", color: "#00ff00" })).status).toBe(404);
    expect((await update({ name: "Order", newName: "X" })).status).toBe(400);
  });
});
