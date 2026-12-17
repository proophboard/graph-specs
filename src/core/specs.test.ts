import { describe, expect, it } from "vitest";
import { resolveSpecPath } from "./specs.js";

describe("resolveSpecPath", () => {
  it("accepts markdown files inside the root", () => {
    expect(resolveSpecPath("/specs", "a/b.md")).toBe("/specs/a/b.md");
  });
  it("rejects traversal, absolute paths and non-markdown files", () => {
    expect(resolveSpecPath("/specs", "../x.md")).toBeNull();
    expect(resolveSpecPath("/specs", "/etc/passwd.md")).toBeNull();
    expect(resolveSpecPath("/specs", "a.txt")).toBeNull();
  });
});
