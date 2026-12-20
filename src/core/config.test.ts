import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, parseConfig } from "./config.js";
import { initSpecs } from "./init.js";

describe("config", () => {
  it("parses a valid config and rejects invalid ones", () => {
    expect(parseConfig('{"specsRoot":"specs/"}')).toEqual({ specsRoot: "specs/" });
    expect(() => parseConfig("nope")).toThrow(/valid JSON/);
    expect(() => parseConfig("{}")).toThrow(/specsRoot/);
  });

  it("parses currentVersion when present", () => {
    expect(parseConfig('{"specsRoot":"specs/","currentVersion":"v2"}')).toEqual({
      specsRoot: "specs/",
      currentVersion: "v2",
    });
    expect(parseConfig('{"specsRoot":"specs/","currentVersion":"v10"}')).toEqual({
      specsRoot: "specs/",
      currentVersion: "v10",
    });
  });

  it("rejects invalid currentVersion values", () => {
    expect(() => parseConfig('{"specsRoot":"specs/","currentVersion":"2"}')).toThrow(/currentVersion/);
    expect(() => parseConfig('{"specsRoot":"specs/","currentVersion":"version2"}')).toThrow(/currentVersion/);
    expect(() => parseConfig('{"specsRoot":"specs/","currentVersion":2}')).toThrow(/currentVersion/);
  });

  it("omits currentVersion from the parsed result when not set", () => {
    const config = parseConfig('{"specsRoot":"specs/"}');
    expect(config.currentVersion).toBeUndefined();
  });

  it("returns null when no config exists", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gs-"));
    try {
      expect(await loadConfig(dir)).toBeNull();
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});

describe("initSpecs", () => {
  it("writes the config and creates artifacts/, stories/ and types/", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gs-"));
    try {
      await initSpecs(dir);
      expect(JSON.parse(await readFile(join(dir, "pb.graph-specs.json"), "utf8"))).toEqual({
        specsRoot: "specs/",
      });
      expect((await readdir(join(dir, "specs"))).sort()).toEqual(["artifacts", "stories", "types"]);
      expect(await loadConfig(dir)).toEqual({ specsRoot: "specs/" });
      await expect(initSpecs(dir)).rejects.toThrow(/already exists/);
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
