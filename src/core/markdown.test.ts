import { describe, expect, it } from "vitest";
import { extractArtifactLinks, extractTags, splitFrontmatter } from "./markdown.js";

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

describe("extractTags", () => {
  it("extracts simple hashtags", () => {
    expect(extractTags("Hello #HotSpot and #Milestone1")).toEqual(["HotSpot", "Milestone1"]);
  });

  it("deduplicates case-insensitively, keeping first-seen casing", () => {
    expect(extractTags("#HotSpot some text #hotspot more #HOTSPOT")).toEqual(["HotSpot"]);
  });

  it("ignores markdown headings (# followed by space)", () => {
    expect(extractTags("# Heading\n## Sub\n#HotSpot")).toEqual(["HotSpot"]);
  });

  it("ignores tags inside fenced code blocks", () => {
    expect(extractTags("before\n```\n#InsideCode\n```\nafter #RealTag")).toEqual(["RealTag"]);
  });

  it("ignores tags inside inline code", () => {
    expect(extractTags("use `#NotATag` here but #RealTag")).toEqual(["RealTag"]);
  });

  it("ignores tags inside tilde fences", () => {
    expect(extractTags("~~~\n#InsideTilde\n~~~\n#Outside")).toEqual(["Outside"]);
  });

  it("ignores pure-digit tags", () => {
    // #123 starts with a digit so the regex doesn't match
    expect(extractTags("#123 is not a tag but #Tag123 is")).toEqual(["Tag123"]);
  });

  it("returns empty array when no tags present", () => {
    expect(extractTags("Just plain text with links and # headings")).toEqual([]);
  });

  it("coexists with artifact links", () => {
    const md = '[Link](/artifacts/some-slug "-> uses") #HotSpot';
    expect(extractTags(md)).toEqual(["HotSpot"]);
  });

  it("does not match # inside URLs or code", () => {
    expect(extractTags("See https://example.com/page#section for details")).toEqual([]);
  });
});
