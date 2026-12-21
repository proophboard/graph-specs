import { describe, expect, it } from "vitest";
import type { ArtifactSummary } from "../shared/types";
import { buildGraph } from "./graph-model";
import { parseHash, toHash } from "./route";
import { searchArtifacts } from "./search";
import { moveStoryCursor, resolveStoryCursor, type StoryCursorContext } from "./StoryGraph";

const artifact = (slug: string, name: string, type: string, relationships: ArtifactSummary["relationships"] = [], tags: string[] = []) =>
  ({ slug, name, type, version: 1, file: `${slug}.v1.md`, relationships, tags }) satisfies ArtifactSummary;

describe("route", () => {
  it("parses and builds hashes", () => {
    expect(parseHash("")).toEqual({ view: "artifacts", id: null });
    expect(parseHash("#/types")).toEqual({ view: "types", id: null });
    expect(parseHash("#/types/order-item")).toEqual({ view: "types", id: "order-item" });
    expect(parseHash("#/artifacts/entity-a")).toEqual({ view: "artifacts", id: "entity-a" });
    expect(parseHash("#/unknown/x")).toEqual({ view: "artifacts", id: "x" });
    expect(parseHash("#/artifacts/%E0%A4%A")).toEqual({ view: "artifacts", id: null });
    expect(toHash({ view: "artifacts", id: "entity-a" })).toBe("#/artifacts/entity-a");
    expect(toHash({ view: "types", id: null })).toBe("#/types");
    expect(parseHash(toHash({ view: "artifacts", id: "a b/ü" }))).toEqual({ view: "artifacts", id: "a b/ü" });
  });
});

describe("searchArtifacts", () => {
  const all = [
    artifact("entity-order", "Order", "Entity", [], []),
    artifact("event-order-placed", "Order Placed", "Event", [], ["HotSpot"]),
    artifact("entity-reorder", "Reorder", "Entity", [], ["HotSpot", "Milestone1"]),
    artifact("read-model-customer", "Customer", "Read Model"),
  ];
  it("ranks name prefix, then name contains, then others; needs all terms", () => {
    expect(searchArtifacts(all, "order").map((a) => a.slug)).toEqual([
      "entity-order",
      "event-order-placed",
      "entity-reorder",
    ]);
    expect(searchArtifacts(all, "event order").map((a) => a.slug)).toEqual(["event-order-placed"]);
    expect(searchArtifacts(all, "read model").map((a) => a.slug)).toEqual(["read-model-customer"]);
  });
  it("is empty for an empty query and respects the limit", () => {
    expect(searchArtifacts(all, "  ")).toEqual([]);
    expect(searchArtifacts(all, "e", 2)).toHaveLength(2);
  });
  it("filters by a single tag term (#tag)", () => {
    expect(searchArtifacts(all, "#HotSpot").map((a) => a.slug)).toEqual([
      "event-order-placed",
      "entity-reorder",
    ]);
  });
  it("filters by multiple tag terms (all must match)", () => {
    expect(searchArtifacts(all, "#HotSpot #Milestone1").map((a) => a.slug)).toEqual([
      "entity-reorder",
    ]);
  });
  it("combines tag and text terms", () => {
    expect(searchArtifacts(all, "#HotSpot order").map((a) => a.slug)).toEqual([
      "event-order-placed",
      "entity-reorder",
    ]);
  });
  it("tag matching is case-insensitive", () => {
    expect(searchArtifacts(all, "#hotspot").map((a) => a.slug)).toEqual([
      "event-order-placed",
      "entity-reorder",
    ]);
  });
});

describe("buildGraph", () => {
  const a = artifact("entity-a", "A", "Entity", [
    { direction: "incoming", label: "knows", slug: "entity-b", exists: true },
    { direction: "incoming", label: "likes", slug: "entity-b", exists: true },
    { direction: "outgoing", label: "", slug: "entity-b", exists: true },
    { direction: "outgoing", label: "uses", slug: "entity-gone", exists: false },
  ]);
  const b = artifact("entity-b", "B", "Entity");
  it("merges relationships per neighbor and direction, keeps dangling ones", () => {
    const g = buildGraph(a, new Map([[b.slug, b]]), () => undefined);
    expect(g.incoming).toEqual([{ slug: "entity-b", exists: true, artifact: b, labels: ["knows", "likes"], category: undefined }]);
    expect(g.outgoing).toEqual([
      { slug: "entity-b", exists: true, artifact: b, labels: [], category: undefined },
      { slug: "entity-gone", exists: false, artifact: null, labels: ["uses"], category: undefined },
    ]);
  });
});

describe("story graph cursor navigation", () => {
  const startCtx: StoryCursorContext = {
    selectionType: "start",
    prevIndex: null,
    hasFocus: true,
    nextIndex: 2,
    candidateSlugs: [],
    canAddStep: false,
  };

  const midCtx: StoryCursorContext = {
    selectionType: "step",
    prevIndex: 1,
    hasFocus: true,
    nextIndex: 3,
    candidateSlugs: [],
    canAddStep: false,
  };

  const endWithCandidatesCtx: StoryCursorContext = {
    selectionType: "step",
    prevIndex: null,
    hasFocus: true,
    nextIndex: null,
    candidateSlugs: ["c-one", "c-two", "c-three"],
    canAddStep: false,
  };

  const endNoCandidatesCtx: StoryCursorContext = {
    selectionType: "step",
    prevIndex: 1,
    hasFocus: true,
    nextIndex: null,
    candidateSlugs: [],
    canAddStep: true,
  };

  const endAddingBusyCtx: StoryCursorContext = {
    ...endNoCandidatesCtx,
    canAddStep: false,
  };

  it("defaults cursor to start when start is selected, and to focus when a step is selected", () => {
    expect(resolveStoryCursor(null, startCtx)).toEqual({ col: "start" });
    expect(resolveStoryCursor(null, midCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor(null, endWithCandidatesCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "candidate", slug: "removed" }, endWithCandidatesCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "prev", index: 99 }, midCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "start" }, midCtx)).toEqual({ col: "focus" });
  });

  it("moves horizontally between start/prev, focus, and next", () => {
    expect(moveStoryCursor(null, "ArrowLeft", startCtx)).toEqual({ col: "start" });
    expect(moveStoryCursor(null, "ArrowRight", startCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowRight", startCtx)).toEqual({ col: "next", index: 2 });
    expect(moveStoryCursor({ col: "next", index: 2 }, "ArrowRight", startCtx)).toEqual({ col: "next", index: 2 });
    expect(moveStoryCursor({ col: "next", index: 2 }, "ArrowLeft", startCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowLeft", startCtx)).toEqual({ col: "start" });

    expect(moveStoryCursor(null, "ArrowLeft", midCtx)).toEqual({ col: "prev", index: 1 });
    expect(moveStoryCursor({ col: "prev", index: 1 }, "ArrowLeft", midCtx)).toEqual({ col: "prev", index: 1 });
    expect(moveStoryCursor({ col: "prev", index: 1 }, "ArrowRight", midCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowRight", midCtx)).toEqual({ col: "next", index: 3 });
  });

  it("moves into and vertically across candidates, clamping at ends", () => {
    expect(moveStoryCursor(null, "ArrowRight", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-one" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-one" }, "ArrowUp", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-one" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-one" }, "ArrowDown", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-two" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-two" }, "ArrowDown", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-three" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-three" }, "ArrowDown", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-three" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-two" }, "ArrowLeft", endWithCandidatesCtx)).toEqual({ col: "focus" });
  });

  it("moves to the add step button when moving right at the end with no candidates", () => {
    expect(moveStoryCursor(null, "ArrowRight", endNoCandidatesCtx)).toEqual({ col: "add" });
    expect(moveStoryCursor({ col: "add" }, "ArrowRight", endNoCandidatesCtx)).toEqual({ col: "add" });
    expect(moveStoryCursor({ col: "add" }, "ArrowLeft", endNoCandidatesCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "add" }, endAddingBusyCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor(null, "ArrowRight", endAddingBusyCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowUp", midCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowDown", midCtx)).toEqual({ col: "focus" });
  });
});
