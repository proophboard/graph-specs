import { describe, expect, it } from "vitest";
import type { TagConfig } from "../shared/types";
import { parseTagTrigger, queryTags } from "./tag-autocomplete";

const tag = (name: string, color?: string, icon?: string): TagConfig & { file: string } => ({
  name,
  ...(color ? { color } : {}),
  ...(icon ? { icon } : {}),
  file: `${name.toLowerCase()}.json`,
});

const tags = [
  tag("HotSpot", "red-500", "AlertCircle"),
  tag("Milestone", "blue-400", "Flag"),
  tag("WIP", "amber-300"),
  tag("Deprecated", "gray-500", "Archive"),
];

describe("parseTagTrigger", () => {
  it("triggers on #Letter at the cursor", () => {
    expect(parseTagTrigger("#H")).toEqual({ query: "H", start: 0 });
    expect(parseTagTrigger("#HotSpot")).toEqual({ query: "HotSpot", start: 0 });
    expect(parseTagTrigger("#_private")).toEqual({ query: "_private", start: 0 });
  });

  it("triggers after whitespace or non-word characters", () => {
    expect(parseTagTrigger("See #Hot")).toEqual({ query: "Hot", start: 4 });
    expect(parseTagTrigger("tag, #WIP")).toEqual({ query: "WIP", start: 5 });
    expect(parseTagTrigger("- #Milestone")).toEqual({ query: "Milestone", start: 2 });
  });

  it("does not trigger for a bare # with no letters", () => {
    expect(parseTagTrigger("#")).toBeNull();
    expect(parseTagTrigger("# heading")).toBeNull();
  });

  it("does not trigger when # is preceded by a word character (inside a token)", () => {
    expect(parseTagTrigger("foo#Bar")).toBeNull();
    expect(parseTagTrigger("1#Tag")).toBeNull();
  });

  it("does not trigger for double-##", () => {
    expect(parseTagTrigger("##Heading")).toBeNull();
  });

  it("does not trigger for digit-only tag bodies", () => {
    // The pattern requires [A-Za-z_] as the first character.
    expect(parseTagTrigger("#123")).toBeNull();
  });

  it("triggers after non-word punctuation", () => {
    expect(parseTagTrigger("(#Foo")).toEqual({ query: "Foo", start: 1 });
    expect(parseTagTrigger("[#Bar")).toEqual({ query: "Bar", start: 1 });
  });

  it("matches the last trigger on the line", () => {
    expect(parseTagTrigger("#Foo and #Bar")).toEqual({ query: "Bar", start: 9 });
  });

  it("returns the full query so far", () => {
    expect(parseTagTrigger("#HotSp")).toEqual({ query: "HotSp", start: 0 });
  });
});

describe("queryTags", () => {
  it("returns all tags for an empty query", () => {
    expect(queryTags(tags, "")).toEqual({ items: tags });
  });

  it("filters by prefix, case-insensitive", () => {
    expect(queryTags(tags, "hot").items.map((t) => t.name)).toEqual(["HotSpot"]);
    expect(queryTags(tags, "HOT").items.map((t) => t.name)).toEqual(["HotSpot"]);
    expect(queryTags(tags, "mi").items.map((t) => t.name)).toEqual(["Milestone"]);
    expect(queryTags(tags, "Mi").items.map((t) => t.name)).toEqual(["Milestone"]);
  });

  it("returns multiple matches", () => {
    // 'dep' matches Deprecated; 'd' matches Deprecated only (HotSpot, Milestone, WIP don't start with d)
    expect(queryTags(tags, "d").items.map((t) => t.name)).toEqual(["Deprecated"]);
  });

  it("returns an empty list for a query that matches nothing", () => {
    expect(queryTags(tags, "xyz").items).toHaveLength(0);
  });

  it("respects the limit", () => {
    expect(queryTags(tags, "", 2).items).toHaveLength(2);
  });

  it("is a prefix match, not a substring match", () => {
    // 'pot' is a substring of HotSpot but not a prefix
    expect(queryTags(tags, "pot").items).toHaveLength(0);
  });
});
