import { describe, expect, it } from "vitest";
import type { ArtifactSummary, ArtifactType } from "../shared/types";
import { artifactLinkMarkdown } from "../shared/artifact-link";
import { parseArtifactTrigger, queryArtifacts } from "./artifact-autocomplete";

const artifact = (name: string, type: string, slug: string): ArtifactSummary => ({
  name,
  type,
  version: 1,
  slug,
  file: `artifacts/${slug}.v1.md`,
  relationships: [],
  tags: [],
});
const types: ArtifactType[] = [
  { name: "Interaction", color: "blue-1", icon: "Hand" },
  { name: "Read Model", color: "green-1", icon: "Table" },
  { name: "Entity", color: "amber-1", icon: "Box" },
];
const artifacts = [
  artifact("Drag Card", "Interaction", "interaction-drag-card"),
  artifact("Drop Card", "Interaction", "interaction-drop-card"),
  artifact("Drag Log", "Read Model", "read-model-drag-log"),
  artifact("Card", "Entity", "entity-card"),
];

describe("parseArtifactTrigger", () => {
  it("triggers on /artifacts at the line start or after whitespace", () => {
    expect(parseArtifactTrigger("/artifacts")).toEqual({ query: "", start: 0 });
    expect(parseArtifactTrigger("See /artifacts")).toEqual({ query: "", start: 4 });
    expect(parseArtifactTrigger("- /artifacts interaction drag")).toEqual({ query: "interaction drag", start: 2 });
    expect(parseArtifactTrigger("/artifacts ")).toEqual({ query: "", start: 0 });
  });

  it("starts with /art, before the keyword is complete", () => {
    expect(parseArtifactTrigger("/art")).toEqual({ query: "", start: 0 });
    expect(parseArtifactTrigger("See /artif")).toEqual({ query: "", start: 4 });
    expect(parseArtifactTrigger("/ar")).toBeNull();
    expect(parseArtifactTrigger("/arts")).toBeNull();
    expect(parseArtifactTrigger("/art drag")).toBeNull();
  });

  it("does not trigger inside words, on link targets or when the trigger is not at the cursor", () => {
    expect(parseArtifactTrigger("x/artifacts")).toBeNull();
    expect(parseArtifactTrigger("[A](/artifacts")).toBeNull();
    expect(parseArtifactTrigger("[A](/artifacts/entity-a)")).toBeNull();
    expect(parseArtifactTrigger("/artifactsX")).toBeNull();
    expect(parseArtifactTrigger("plain text")).toBeNull();
    expect(parseArtifactTrigger("/artifacts drag (see")).toBeNull();
  });

  it("takes the last trigger on the line", () => {
    expect(parseArtifactTrigger("/artifacts a /artifacts b")).toEqual({ query: "b", start: 13 });
  });
});

describe("queryArtifacts", () => {
  it("lists everything for an empty query", () => {
    const r = queryArtifacts(artifacts, types, "");
    expect(r.types).toEqual([]);
    expect(r.items).toHaveLength(4);
  });

  it("filters by type with the first word, spelling-insensitive and by prefix", () => {
    expect(queryArtifacts(artifacts, types, "interaction").items.map((a) => a.slug)).toEqual([
      "interaction-drag-card",
      "interaction-drop-card",
    ]);
    expect(queryArtifacts(artifacts, types, "inter").types.map((t) => t.name)).toEqual(["Interaction"]);
    expect(queryArtifacts(artifacts, types, "readmodel").items.map((a) => a.slug)).toEqual(["read-model-drag-log"]);
    expect(queryArtifacts(artifacts, types, "read-model").items.map((a) => a.slug)).toEqual(["read-model-drag-log"]);
  });

  it("filters by name with the remaining words", () => {
    const r = queryArtifacts(artifacts, types, "interaction drag");
    expect(r.items.map((a) => a.slug)).toEqual(["interaction-drag-card"]);
    expect(r.nameQuery).toBe("drag");
  });

  it("treats all words as name filter when the first word is no type", () => {
    const r = queryArtifacts(artifacts, types, "drag");
    expect(r.types).toEqual([]);
    expect(r.items.map((a) => a.slug)).toEqual(["interaction-drag-card", "read-model-drag-log"]);
  });
});

describe("artifactLinkMarkdown", () => {
  it("builds an outgoing link with the cursor inside the label", () => {
    const link = artifactLinkMarkdown("Drag [Card]", "interaction-drag-card");
    expect(link.text).toBe('[Drag \\[Card\\]](/artifacts/interaction-drag-card "-> ")');
    expect(link.text.slice(0, link.cursor)).toMatch(/"-> $/);
    expect(link.text.slice(link.cursor)).toBe('")');
  });
});
