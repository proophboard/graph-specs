import { describe, expect, it } from "vitest";
import type { ArtifactSummary, StorySummary } from "../shared/types";
import { buildGraph } from "./graph-model";
import { addRecentItem, resolveRecentItems } from "./recent";
import { parseHash, toHash } from "./route";
import { searchArtifacts, searchStories } from "./search";
import { moveStoryCursor, resolveStoryCursor, type StoryCursorContext } from "./StoryGraph";

const artifact = (slug: string, name: string, type: string, relationships: ArtifactSummary["relationships"] = [], tags: string[] = []) =>
  ({ slug, name, type, version: 1, file: `${slug}.v1.md`, relationships, tags }) satisfies ArtifactSummary;

const story = (id: string, name: string, category: string) =>
  ({ id, name, category }) satisfies StorySummary;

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

describe("searchStories", () => {
  const all = [
    story("checkout/place-order", "Place Order", "Checkout"),
    story("checkout/reorder", "Reorder", "Checkout"),
    story("orders/order-placed", "Order Placed", "Orders"),
    story("billing/pay-invoice", "Pay Invoice", "Billing"),
  ];
  it("ranks name prefix, then name contains, then category/id matches; requires all terms", () => {
    expect(searchStories(all, "order").map((s) => s.id)).toEqual([
      "orders/order-placed",
      "checkout/place-order",
      "checkout/reorder",
    ]);
    expect(searchStories(all, "checkout order").map((s) => s.id)).toEqual([
      "checkout/place-order",
      "checkout/reorder",
    ]);
    expect(searchStories(all, "billing").map((s) => s.id)).toEqual(["billing/pay-invoice"]);
  });
  it("is empty for an empty query and respects the limit", () => {
    expect(searchStories(all, "   ")).toEqual([]);
    expect(searchStories(all, "o", 2)).toHaveLength(2);
  });
});

describe("recent items", () => {
  it("prepends, deduplicates by kind and id, and caps the list", () => {
    let list = addRecentItem([], { kind: "artifact", id: "entity-a" }, 3);
    list = addRecentItem(list, { kind: "story", id: "flow/one" }, 3);
    list = addRecentItem(list, { kind: "artifact", id: "entity-b" }, 3);
    list = addRecentItem(list, { kind: "story", id: "flow/one" }, 3);
    expect(list).toEqual([
      { kind: "story", id: "flow/one" },
      { kind: "artifact", id: "entity-b" },
      { kind: "artifact", id: "entity-a" },
    ]);
    list = addRecentItem(list, { kind: "artifact", id: "entity-c" }, 3);
    expect(list).toEqual([
      { kind: "artifact", id: "entity-c" },
      { kind: "story", id: "flow/one" },
      { kind: "artifact", id: "entity-b" },
    ]);
  });

  it("keeps distinct entries when an artifact and a story share the same id", () => {
    const list = addRecentItem([{ kind: "artifact", id: "x" }], { kind: "story", id: "x" }, 5);
    expect(list).toEqual([
      { kind: "story", id: "x" },
      { kind: "artifact", id: "x" },
    ]);
  });

  it("resolves only existing artifacts and stories up to the display limit", () => {
    const a1 = artifact("a1", "A1", "Entity");
    const a2 = artifact("a2", "A2", "Entity");
    const s1 = story("cat/s1", "S1", "Cat");
    const bySlug = new Map([
      ["a1", a1],
      ["a2", a2],
    ]);
    const storiesById = new Map([["cat/s1", s1]]);
    const resolved = resolveRecentItems(
      [
        { kind: "artifact", id: "deleted" },
        { kind: "story", id: "cat/s1" },
        { kind: "artifact", id: "a1" },
        { kind: "story", id: "cat/missing" },
        { kind: "artifact", id: "a2" },
      ],
      bySlug,
      storiesById,
      2,
    );
    expect(resolved).toEqual([
      { kind: "story", story: s1 },
      { kind: "artifact", artifact: a1 },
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
  const step = (branch: string, index: number) => ({
    index,
    artifactSlug: `slug-${index}`,
    content: "",
    branch,
    forkedFrom: null,
    branchStarts: [],
    joinsInto: null,
    joinedBy: [],
  });

  const startCtx: StoryCursorContext = {
    selectionType: "start",
    prevStep: null,
    joinedPrevSteps: [],
    hasFocus: true,
    nextStep: step("", 2),
    joinNextStep: null,
    branchStarts: [],
    candidateSlugs: [],
    canBranch: false,
    canAddStep: false,
    canJoin: false,
  };

  const midCtx: StoryCursorContext = {
    selectionType: "step",
    prevStep: step("", 1),
    joinedPrevSteps: [],
    hasFocus: true,
    nextStep: step("", 3),
    joinNextStep: null,
    branchStarts: [],
    candidateSlugs: [],
    canBranch: false,
    canAddStep: false,
    canJoin: false,
  };

  const joinedCtx: StoryCursorContext = {
    selectionType: "step",
    prevStep: step("", 1),
    joinedPrevSteps: [step("gold", 2)],
    hasFocus: true,
    nextStep: null,
    joinNextStep: null,
    branchStarts: [],
    candidateSlugs: [],
    canBranch: false,
    canAddStep: true,
    canJoin: false,
  };

  const joinTargetCtx: StoryCursorContext = {
    selectionType: "step",
    prevStep: step("", 1),
    joinedPrevSteps: [],
    hasFocus: true,
    nextStep: null,
    joinNextStep: step("", 3),
    branchStarts: [],
    candidateSlugs: [],
    canBranch: false,
    canAddStep: false,
    canJoin: false,
  };

  const forkCtx: StoryCursorContext = {
    selectionType: "step",
    prevStep: step("", 1),
    joinedPrevSteps: [],
    hasFocus: true,
    nextStep: null,
    joinNextStep: null,
    branchStarts: [step("gold", 1), step("silver", 1)],
    candidateSlugs: [],
    canBranch: false,
    canAddStep: false,
    canJoin: false,
  };

  const nextBranchableCtx: StoryCursorContext = {
    selectionType: "step",
    prevStep: null,
    joinedPrevSteps: [],
    hasFocus: true,
    nextStep: step("", 2),
    joinNextStep: null,
    branchStarts: [step("alt", 1)],
    candidateSlugs: [],
    canBranch: true,
    canAddStep: false,
    canJoin: false,
  };

  const endWithCandidatesCtx: StoryCursorContext = {
    selectionType: "step",
    prevStep: null,
    joinedPrevSteps: [],
    hasFocus: true,
    nextStep: null,
    joinNextStep: null,
    branchStarts: [],
    candidateSlugs: ["c-one", "c-two", "c-three"],
    canBranch: false,
    canAddStep: false,
    canJoin: false,
  };

  const endWithCandidatesBranchableCtx: StoryCursorContext = {
    ...endWithCandidatesCtx,
    canBranch: true,
  };

  const endNoCandidatesCtx: StoryCursorContext = {
    selectionType: "step",
    prevStep: step("", 1),
    joinedPrevSteps: [],
    hasFocus: true,
    nextStep: null,
    joinNextStep: null,
    branchStarts: [],
    candidateSlugs: [],
    canBranch: false,
    canAddStep: true,
    canJoin: false,
  };

  const endJoinableCtx: StoryCursorContext = {
    ...endNoCandidatesCtx,
    canAddStep: false,
    canJoin: true,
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
    expect(resolveStoryCursor({ col: "prev", branch: "", index: 99 }, midCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "start" }, midCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "branch", branch: "gone" }, forkCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "joinPrev", branch: "gold", index: 2 }, joinedCtx)).toEqual({ col: "joinPrev", branch: "gold", index: 2 });
  });

  it("moves horizontally between start/prev, focus, and next", () => {
    expect(moveStoryCursor(null, "ArrowLeft", startCtx)).toEqual({ col: "start" });
    expect(moveStoryCursor(null, "ArrowRight", startCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowRight", startCtx)).toEqual({ col: "next", branch: "", index: 2 });
    expect(moveStoryCursor({ col: "next", branch: "", index: 2 }, "ArrowRight", startCtx)).toEqual({ col: "next", branch: "", index: 2 });
    expect(moveStoryCursor({ col: "next", branch: "", index: 2 }, "ArrowLeft", startCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowLeft", startCtx)).toEqual({ col: "start" });

    expect(moveStoryCursor(null, "ArrowLeft", midCtx)).toEqual({ col: "prev", branch: "", index: 1 });
    expect(moveStoryCursor({ col: "prev", branch: "", index: 1 }, "ArrowLeft", midCtx)).toEqual({ col: "prev", branch: "", index: 1 });
    expect(moveStoryCursor({ col: "prev", branch: "", index: 1 }, "ArrowRight", midCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowRight", midCtx)).toEqual({ col: "next", branch: "", index: 3 });
  });

  it("stacks joined source nodes, remove-join buttons, and the join branch button below prev in the left column", () => {
    const withJoinBtn: StoryCursorContext = { ...joinedCtx, canJoin: true };
    expect(moveStoryCursor({ col: "focus" }, "ArrowLeft", withJoinBtn)).toEqual({ col: "prev", branch: "", index: 1 });
    expect(moveStoryCursor({ col: "prev", branch: "", index: 1 }, "ArrowDown", withJoinBtn)).toEqual({ col: "joinPrev", branch: "gold", index: 2 });
    expect(moveStoryCursor({ col: "joinPrev", branch: "gold", index: 2 }, "ArrowDown", withJoinBtn)).toEqual({ col: "removeJoinPrev", branch: "gold", index: 2 });
    expect(moveStoryCursor({ col: "removeJoinPrev", branch: "gold", index: 2 }, "ArrowDown", withJoinBtn)).toEqual({ col: "join" });
    expect(moveStoryCursor({ col: "join" }, "ArrowDown", withJoinBtn)).toEqual({ col: "join" });
    expect(moveStoryCursor({ col: "join" }, "ArrowUp", withJoinBtn)).toEqual({ col: "removeJoinPrev", branch: "gold", index: 2 });
    expect(moveStoryCursor({ col: "removeJoinPrev", branch: "gold", index: 2 }, "ArrowUp", withJoinBtn)).toEqual({ col: "joinPrev", branch: "gold", index: 2 });
    expect(moveStoryCursor({ col: "joinPrev", branch: "gold", index: 2 }, "ArrowRight", withJoinBtn)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "removeJoinPrev", branch: "gold", index: 2 }, "ArrowRight", withJoinBtn)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "join" }, "ArrowRight", withJoinBtn)).toEqual({ col: "focus" });
  });

  it("navigates right to a join target step and down to its remove-join button", () => {
    expect(moveStoryCursor({ col: "focus" }, "ArrowRight", joinTargetCtx)).toEqual({ col: "next", branch: "", index: 3 });
    expect(moveStoryCursor({ col: "next", branch: "", index: 3 }, "ArrowDown", joinTargetCtx)).toEqual({ col: "removeJoinNext" });
    expect(moveStoryCursor({ col: "removeJoinNext" }, "ArrowUp", joinTargetCtx)).toEqual({ col: "next", branch: "", index: 3 });
    expect(moveStoryCursor({ col: "removeJoinNext" }, "ArrowLeft", joinTargetCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "next", branch: "", index: 3 }, "ArrowLeft", joinTargetCtx)).toEqual({ col: "focus" });
  });

  it("moves into branch targets and remove-branch buttons at fork points", () => {
    expect(moveStoryCursor(null, "ArrowRight", forkCtx)).toEqual({ col: "branch", branch: "gold" });
    expect(moveStoryCursor({ col: "branch", branch: "gold" }, "ArrowDown", forkCtx)).toEqual({ col: "removeBranch", branch: "gold" });
    expect(moveStoryCursor({ col: "removeBranch", branch: "gold" }, "ArrowDown", forkCtx)).toEqual({ col: "branch", branch: "silver" });
    expect(moveStoryCursor({ col: "branch", branch: "silver" }, "ArrowDown", forkCtx)).toEqual({ col: "removeBranch", branch: "silver" });
    expect(moveStoryCursor({ col: "removeBranch", branch: "silver" }, "ArrowDown", forkCtx)).toEqual({ col: "removeBranch", branch: "silver" });
    expect(moveStoryCursor({ col: "removeBranch", branch: "silver" }, "ArrowUp", forkCtx)).toEqual({ col: "branch", branch: "silver" });
    expect(moveStoryCursor({ col: "branch", branch: "silver" }, "ArrowUp", forkCtx)).toEqual({ col: "removeBranch", branch: "gold" });
    expect(moveStoryCursor({ col: "removeBranch", branch: "gold" }, "ArrowLeft", forkCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "branch", branch: "gold" }, "ArrowLeft", forkCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "branch", branch: "gold" }, "ArrowRight", forkCtx)).toEqual({ col: "branch", branch: "gold" });
  });

  it("moves into and vertically across candidates, clamping at ends", () => {
    expect(moveStoryCursor(null, "ArrowRight", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-one" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-one" }, "ArrowUp", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-one" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-one" }, "ArrowDown", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-two" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-two" }, "ArrowDown", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-three" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-three" }, "ArrowDown", endWithCandidatesCtx)).toEqual({ col: "candidate", slug: "c-three" });
    expect(moveStoryCursor({ col: "candidate", slug: "c-two" }, "ArrowLeft", endWithCandidatesCtx)).toEqual({ col: "focus" });
  });

  it("moves to the add step button at the end with no candidates and join button in the left column", () => {
    expect(moveStoryCursor(null, "ArrowRight", endNoCandidatesCtx)).toEqual({ col: "add" });
    expect(moveStoryCursor({ col: "add" }, "ArrowRight", endNoCandidatesCtx)).toEqual({ col: "add" });
    expect(moveStoryCursor({ col: "add" }, "ArrowLeft", endNoCandidatesCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "add" }, endAddingBusyCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor(null, "ArrowRight", endAddingBusyCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowUp", midCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowDown", midCtx)).toEqual({ col: "focus" });
    expect(moveStoryCursor({ col: "focus" }, "ArrowLeft", endJoinableCtx)).toEqual({ col: "prev", branch: "", index: 1 });
    expect(moveStoryCursor({ col: "prev", branch: "", index: 1 }, "ArrowDown", endJoinableCtx)).toEqual({ col: "join" });
    expect(moveStoryCursor({ col: "join" }, "ArrowRight", endJoinableCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "join" }, endNoCandidatesCtx)).toEqual({ col: "focus" });
  });

  it("moves down from next/candidates through branch targets to the create branch button", () => {
    expect(moveStoryCursor({ col: "focus" }, "ArrowRight", nextBranchableCtx)).toEqual({ col: "next", branch: "", index: 2 });
    expect(moveStoryCursor({ col: "next", branch: "", index: 2 }, "ArrowDown", nextBranchableCtx)).toEqual({ col: "branch", branch: "alt" });
    expect(moveStoryCursor({ col: "branch", branch: "alt" }, "ArrowDown", nextBranchableCtx)).toEqual({ col: "removeBranch", branch: "alt" });
    expect(moveStoryCursor({ col: "removeBranch", branch: "alt" }, "ArrowDown", nextBranchableCtx)).toEqual({ col: "createBranch" });
    expect(moveStoryCursor({ col: "createBranch" }, "ArrowDown", nextBranchableCtx)).toEqual({ col: "createBranch" });
    expect(moveStoryCursor({ col: "createBranch" }, "ArrowUp", nextBranchableCtx)).toEqual({ col: "removeBranch", branch: "alt" });
    expect(moveStoryCursor({ col: "createBranch" }, "ArrowLeft", nextBranchableCtx)).toEqual({ col: "focus" });
    expect(resolveStoryCursor({ col: "createBranch" }, startCtx)).toEqual({ col: "start" });

    expect(moveStoryCursor({ col: "candidate", slug: "c-three" }, "ArrowDown", endWithCandidatesBranchableCtx)).toEqual({ col: "createBranch" });
    expect(moveStoryCursor({ col: "createBranch" }, "ArrowUp", endWithCandidatesBranchableCtx)).toEqual({ col: "candidate", slug: "c-three" });
  });
});
