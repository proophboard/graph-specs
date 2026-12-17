import { describe, expect, it } from "vitest";
import { extractArtifactLinks, splitFrontmatter } from "./markdown.js";

describe("splitFrontmatter", () => {
  it("parses what renderArtifact writes", () => {
    const { data, body } = splitFrontmatter('---\nname: "Say \\"hi\\": #1"\ntype: "Entity"\nversion: 2\n---\n\n# Body\n');
    expect(data).toEqual({ name: 'Say "hi": #1', type: "Entity", version: 2 });
    expect(body).toBe("# Body\n");
  });
  it("returns the whole text when there is no frontmatter", () => {
    expect(splitFrontmatter("# Just text")).toEqual({ data: {}, body: "# Just text" });
  });
});

describe("extractArtifactLinks", () => {
  it("reads direction and label from the title", () => {
    const md = [
      '[A](/artifacts/component-sidebar "-> contains")',
      '[B](/artifacts/event-todo-added "<- projects into")',
      '[C](/artifacts/event-x "uses")',
      "[D](/artifacts/event-y)",
      "[E](/artifacts/event-z 'single')",
      '[F](/artifacts/event-w "->")',
      '[G](/artifacts/event-v "<-   spaced  ")',
    ].join("\n");
    expect(extractArtifactLinks(md)).toEqual([
      { slug: "component-sidebar", direction: "outgoing", label: "contains" },
      { slug: "event-todo-added", direction: "incoming", label: "projects into" },
      { slug: "event-x", direction: "outgoing", label: "uses" },
      { slug: "event-y", direction: "outgoing", label: "" },
      { slug: "event-z", direction: "outgoing", label: "single" },
      { slug: "event-w", direction: "outgoing", label: "" },
      { slug: "event-v", direction: "incoming", label: "spaced" },
    ]);
  });

  it("ignores code, images and other links", () => {
    const md = [
      "`[a](/artifacts/inline-code)`",
      "```md",
      "[b](/artifacts/fenced)",
      "```",
      "~~~",
      "[c](/artifacts/tilde)",
      "~~~",
      "![d](/artifacts/image)",
      "[e](https://example.com/artifacts/web)",
      "[f](../artifacts/relative.md)",
      '[g](/artifacts/Not_Valid "x")',
      "[ok](/artifacts/real-one)",
    ].join("\n");
    expect(extractArtifactLinks(md).map((l) => l.slug)).toEqual(["real-one"]);
  });
});
