/**
 * StoryGraph
 *
 * Renders the story as a three-column graph laid out in three rows:
 *   - header row:    "Step n" badges (with remove button)
 *   - node row:      start icon / prev step  →  focused step  →  next step or candidates,
 *                    vertically centered on one line
 *   - description row: step descriptions for prev, focus and next steps
 *
 * When no steps exist yet, shows a full-screen picker to choose the starting artifact.
 * When the focused step has no next step, the right column shows the outgoing neighbors
 * of the focused artifact as candidates — clicking one calls onAddStep.
 * When all three positions are occupied, clicking the prev/next nodes shifts focus.
 *
 * Edges use the same gradient stroke + arrowhead + label style as the artifact graph.
 *
 * Rerender discipline: the story detail and the data context hand us fresh object
 * identities on every save/reload even when their content is unchanged. Saving a
 * step description must not re-render the whole graph, so this module stabilizes
 * every derived identity (steps list, step objects, candidate rows) with content
 * signatures (see useSignatureMemo), keeps all event callbacks stable across
 * renders, and wraps each row component in memo() so the graph DOM stays put
 * while only the edited description cell updates.
 */

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Play, Plus, Trash2, X } from "lucide-react";
import type { ArtifactSummary, StoryDetail, StoryStep } from "../shared/types";
import { api, errorMessage } from "./api";
import { useData } from "./data";
import { TypeBadge, TypeChip, colorVars, tokenOf } from "./icons";
import { MarkdownDescription, type MarkdownDescriptionHandle } from "./MarkdownDescription";
import { ConfirmDialog } from "./ui";
import { useToast } from "./toast";
import { useSignatureMemo, useStableList } from "./useSignatureMemo";

// ── Artifact picker (starting artifact / candidate next step) ─────────────────

interface ArtifactPickerProps {
  /** If provided, only show outgoing neighbors of this artifact as candidates. */
  candidatesOf?: ArtifactSummary;
  onPick: (slug: string) => void;
  onClose?: () => void;
  title: string;
}

function ArtifactPicker({ candidatesOf, onPick, onClose, title }: ArtifactPickerProps) {
  const { artifacts, bySlug, typeFor } = useData();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);

  const candidates: ArtifactSummary[] = useMemo(() => {
    if (candidatesOf) {
      return candidatesOf.relationships
        .filter((r) => r.direction === "outgoing" && r.exists)
        .map((r) => bySlug.get(r.slug))
        .filter((a): a is ArtifactSummary => a !== undefined);
    }
    return artifacts;
  }, [candidatesOf, artifacts, bySlug]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (a) => a.name.toLowerCase().includes(q) || a.type.toLowerCase().includes(q),
    );
  }, [candidates, query]);

  // Group by type category then alphabetically within each group.
  const groups = useMemo(() => {
    const map = new Map<string, ArtifactSummary[]>();
    for (const a of filtered) {
      const cat = typeFor(a.type)?.category ?? "Misc";
      const group = map.get(cat) ?? [];
      group.push(a);
      map.set(cat, group);
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cat, items]) => ({
        cat,
        items: [...items].sort((a, b) => a.name.localeCompare(b.name)),
      }));
  }, [filtered, typeFor]);

  // Flat ordered list matching rendered display order for arrow-key navigation.
  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const activeIndex = flatItems.length === 0 ? -1 : Math.min(active, flatItems.length - 1);
  const activeItem = activeIndex >= 0 ? flatItems[activeIndex] : undefined;

  useEffect(() => {
    if (activeIndex < 0) return;
    listRef.current
      ?.querySelector<HTMLElement>(".story-picker-item.active")
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, flatItems]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      if (flatItems.length === 0) return;
      e.preventDefault();
      setActive((i) => Math.min(Math.min(i, flatItems.length - 1) + 1, flatItems.length - 1));
    } else if (e.key === "ArrowUp") {
      if (flatItems.length === 0) return;
      e.preventDefault();
      setActive((i) => Math.max(Math.min(i, flatItems.length - 1) - 1, 0));
    } else if (e.key === "Escape" && onClose) {
      e.preventDefault();
      onClose();
    }
  };

  let runningIndex = 0;

  return (
    <div className="story-picker-overlay" role="dialog" aria-label={title} onKeyDown={handleKeyDown}>
      <div className="story-picker">
        <div className="story-picker-header">
          <h3>{title}</h3>
          {onClose && (
            <button type="button" className="btn ghost icon" onClick={onClose} title="Cancel">
              <X size={18} />
            </button>
          )}
        </div>
        <div className="story-picker-search">
          <input
            className="input"
            type="search"
            role="combobox"
            aria-label="Filter artifacts"
            aria-expanded={flatItems.length > 0}
            aria-controls={listId}
            aria-activedescendant={activeItem ? `${listId}-${activeIndex}` : undefined}
            placeholder="Filter by name or type…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && activeItem) {
                e.preventDefault();
                onPick(activeItem.slug);
              }
            }}
            autoFocus
          />
        </div>
        <div className="story-picker-list" role="listbox" id={listId} ref={listRef}>
          {groups.length === 0 ? (
            <p className="story-picker-empty">
              {query ? `No artifacts match "${query}".` : "No artifacts available."}
            </p>
          ) : (
            groups.map(({ cat, items }) => (
              <div key={cat} className="story-picker-group">
                <div className="story-picker-group-label">{cat}</div>
                {items.map((a) => {
                  const itemIndex = runningIndex++;
                  const isActive = itemIndex === activeIndex;
                  const type = typeFor(a.type);
                  const color = type?.color ?? "gray-400";
                  return (
                    <button
                      key={a.slug}
                      id={`${listId}-${itemIndex}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      className={`story-picker-item${isActive ? " active" : ""}`}
                      onMouseEnter={() => setActive(itemIndex)}
                      onClick={() => onPick(a.slug)}
                    >
                      <TypeBadge color={color} icon={type?.icon ?? "File"} size={28} />
                      <span className="story-picker-item-text">
                        <span className="story-picker-item-name">{a.name}</span>
                        <TypeChip color={color} name={a.type} />
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ── Step header (badge row) ──────────────────────────────────────────────────

interface StepHeaderProps {
  step: StoryStep;
  onRemove?: () => void;
}

const StepHeader = memo(function StepHeader({ step, onRemove }: StepHeaderProps) {
  return (
    <div className="story-step-badge">
      <span className="story-step-index">Step {step.index}</span>
      {onRemove && (
        <button
          type="button"
          className="btn ghost icon story-step-remove"
          title="Remove this step and all following"
          onClick={onRemove}
        >
          <Trash2 size={13} />
        </button>
      )}
    </div>
  );
});

// ── Step description (description row) ──────────────────────────────────────

interface StepDescProps {
  step: StoryStep;
  storyId: string;
  /** Only the focused step's description is editable. */
  editable: boolean;
  /** Called after a successful save; only wired for the focused (editable) step. */
  onSaved?: (content: string) => void;
  /** Ref for the focused step's description, so graph shortcuts can start editing it. */
  descRef?: React.Ref<MarkdownDescriptionHandle>;
}

const StepDesc = memo(function StepDesc({ step, storyId, editable, onSaved, descRef }: StepDescProps) {
  const { tagConfigFor, bySlug } = useData();
  const toast = useToast();

  const handleSave = useCallback(
    async (content: string) => {
      try {
        await api.updateStep({ storyId, step: step.index, content });
        onSaved?.(content);
      } catch (err) {
        toast.error(errorMessage(err));
        throw err; // MarkdownDescription marks the draft as "Not saved" and keeps it open.
      }
    },
    [storyId, step.index, onSaved, toast],
  );

  const isKnownArtifact = useCallback((slug: string) => bySlug.has(slug), [bySlug]);

  if (!step.content && !editable) return null;

  return (
    <div className="step-desc-view">
      <MarkdownDescription
        ref={editable ? descRef : undefined}
        content={step.content}
        className="step-desc-md"
        onSave={editable ? handleSave : undefined}
        tagConfigFor={tagConfigFor}
        isKnownArtifact={isKnownArtifact}
      />
    </div>
  );
});

// ── Step node (node row) ─────────────────────────────────────────────────────

interface StepNodeProps {
  artifact: ArtifactSummary;
  role: "prev" | "focus" | "next";
  onFocus?: () => void;
  /** Keyboard cursor highlight (data-graph-cursor), driven by the graph shortcuts. */
  cursor?: boolean;
}

const StepNode = memo(function StepNode({ artifact, role, onFocus, cursor }: StepNodeProps) {
  const { typeFor } = useData();
  const type = typeFor(artifact.type);
  const color = type?.color ?? "gray-400";
  const size = role === "focus" ? 44 : 32;
  // The focus node is clickable when the graph focus was derived (start selected)
  // rather than chosen by the user — clicking it then selects that step.
  const isClickable = !!onFocus;

  return (
    <button
      type="button"
      className={`node${role === "focus" ? " focus" : ""}${isClickable ? " story-step-clickable" : ""}`}
      style={colorVars(color)}
      data-node={role}
      data-color={color}
      data-graph-cursor={cursor ? "true" : undefined}
      onClick={isClickable ? onFocus : undefined}
      disabled={!isClickable}
      aria-current={role === "focus" && !isClickable ? "true" : undefined}
    >
      <TypeBadge color={color} icon={type?.icon ?? "File"} size={size} />
      <span className="text">
        <span className="n">{artifact.name}</span>
        <span className="node-meta">
          <TypeChip color={color} name={artifact.type} />
        </span>
      </span>
    </button>
  );
});

// ── Candidate node (outgoing neighbor of focused artifact) ────────────────────

interface CandidateNodeProps {
  artifact: ArtifactSummary;
  label: string;
  onPick: (slug: string) => void;
  /** Keyboard cursor highlight (data-graph-cursor), driven by the graph shortcuts. */
  cursor?: boolean;
}

const CandidateNode = memo(function CandidateNode({ artifact, label, onPick, cursor }: CandidateNodeProps) {
  const { typeFor } = useData();
  const type = typeFor(artifact.type);
  const color = type?.color ?? "gray-400";
  return (
    <button
      type="button"
      className="node story-candidate-node"
      style={colorVars(color)}
      data-color={color}
      data-graph-cursor={cursor ? "true" : undefined}
      onClick={() => onPick(artifact.slug)}
      title={`Add "${artifact.name}" as next step`}
    >
      <TypeBadge color={color} icon={type?.icon ?? "File"} size={32} />
      <span className="text">
        <span className="n">{artifact.name}</span>
        <span className="node-meta">
          <TypeChip color={color} name={artifact.type} />
          {label && <span className="story-candidate-label">{label}</span>}
        </span>
      </span>
      <Plus size={14} className="story-candidate-plus" aria-hidden />
    </button>
  );
});

// ── Edge SVG layer (same gradient + label style as the artifact graph) ─────────

interface EdgeShape {
  key: string;
  d: string;
  /** Palette tokens; the edge fades from the source color to the target color. "primary" = story start. */
  from: string;
  to: string;
  x1: number;
  x2: number;
  label: string;
  lx: number;
  ly: number;
}

interface EdgeLayerProps {
  graphEl: HTMLDivElement | null;
  showStart: boolean;
  prevSlug: string | null;
  focusSlug: string;
  nextSlug: string | null;
  prevLabel: string;
  nextLabel: string;
}

const EdgeLayer = memo(function EdgeLayer({
  graphEl,
  showStart,
  prevSlug,
  focusSlug,
  nextSlug,
  prevLabel,
  nextLabel,
}: EdgeLayerProps) {
  const [edges, setEdges] = useState<EdgeShape[]>([]);

  useLayoutEffect(() => {
    const el = graphEl;
    if (!el) return;

    const measure = () => {
      const box = el.getBoundingClientRect();
      const focusEl = el.querySelector<HTMLElement>("[data-node='focus']");
      if (!focusEl) { setEdges([]); return; }
      const fc = focusEl.getBoundingClientRect();
      const fcy = fc.top + fc.height / 2 - box.top;
      const fcLeft = fc.left - box.left;
      const fcRight = fc.right - box.left;
      const focusColor = tokenOf(focusEl.dataset.color ?? "");
      const out: EdgeShape[] = [];

      // Left edge: start button → focus, or prev step → focus.
      const leftEl = showStart
        ? el.querySelector<HTMLElement>("[data-node='start']")
        : el.querySelector<HTMLElement>("[data-node='prev']");
      if (leftEl) {
        const lc = leftEl.getBoundingClientRect();
        const lcy = lc.top + lc.height / 2 - box.top;
        const sx = lc.right - box.left;
        const ex = fcLeft - 2;
        const mid = (sx + ex) / 2;
        out.push({
          key: showStart ? "start" : "prev",
          d: `M ${sx} ${lcy} C ${mid} ${lcy}, ${mid} ${fcy}, ${ex} ${fcy}`,
          from: showStart ? "primary" : tokenOf(leftEl.dataset.color ?? ""),
          to: focusColor,
          x1: sx,
          x2: ex,
          label: showStart ? "" : prevLabel,
          lx: mid,
          ly: (lcy + fcy) / 2,
        });
      }

      // Right edge: focus → next step or first candidate.
      if (nextSlug) {
        const nextEl = el.querySelector<HTMLElement>("[data-node='next'], .story-candidate-node");
        if (nextEl) {
          const nc = nextEl.getBoundingClientRect();
          const ncy = nc.top + nc.height / 2 - box.top;
          const sx = fcRight;
          const ex = nc.left - box.left - 2;
          const mid = (sx + ex) / 2;
          out.push({
            key: "next",
            d: `M ${sx} ${fcy} C ${mid} ${fcy}, ${mid} ${ncy}, ${ex} ${ncy}`,
            from: focusColor,
            to: tokenOf(nextEl.dataset.color ?? ""),
            x1: sx,
            x2: ex,
            label: nextLabel,
            lx: mid,
            ly: (fcy + ncy) / 2,
          });
        }
      }
      setEdges(out);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // The artifact list loads asynchronously and independently of the story
    // detail. On first load the step nodes may be absent when this effect runs
    // (their artifacts are not in `bySlug` yet), and none of this component's
    // props change when they finally mount — so the effect never re-runs.
    // Watch the DOM for those late insertions and re-measure when they land.
    const mutationObserver = new MutationObserver(measure);
    mutationObserver.observe(el, { childList: true, subtree: true });
    // Also observe the individual node elements so edges are redrawn once their
    // content (icons, fonts) settles — the container size may not change even
    // when a child node's height does.
    const nodeSelectors = [
      "[data-node='focus']",
      "[data-node='start']",
      "[data-node='prev']",
      "[data-node='next']",
      ".story-candidate-node",
    ];
    for (const sel of nodeSelectors) {
      const node = el.querySelector<HTMLElement>(sel);
      if (node) observer.observe(node);
    }
    return () => {
      observer.disconnect();
      mutationObserver.disconnect();
    };
  }, [graphEl, showStart, prevSlug, focusSlug, nextSlug, prevLabel, nextLabel]);

  return (
    <>
      <svg className="edges" width="100%" height="100%" aria-hidden>
        <defs>
          {edges.map((e, i) => (
            <g key={e.key}>
              <linearGradient id={`sg-edge-${i}`} gradientUnits="userSpaceOnUse" x1={e.x1} x2={e.x2} y1="0" y2="0">
                <stop offset="0" style={{ stopColor: e.from === "primary" ? `hsl(var(--primary))` : `hsl(var(--type-${e.from}))` }} />
                <stop offset="1" style={{ stopColor: `hsl(var(--type-${e.to}))` }} />
              </linearGradient>
              <marker id={`sg-arrow-${i}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
                <path d="M 0 0 L 10 5 L 0 10 z" style={{ fill: `hsl(var(--type-${e.to}))` }} />
              </marker>
            </g>
          ))}
        </defs>
        {edges.map((e, i) => (
          <path
            key={e.key}
            d={e.d}
            stroke={`url(#sg-edge-${i})`}
            markerEnd={`url(#sg-arrow-${i})`}
            style={{ color: `hsl(var(--type-${e.to}))` }}
          />
        ))}
      </svg>
      {edges.map(
        (e) =>
          e.label !== "" && (
            <span
              key={e.key}
              className="edge-label"
              style={{ left: e.lx, top: e.ly, ...colorVars(e.to) }}
              title={e.label}
            >
              {e.label}
            </span>
          ),
      )}
    </>
  );
});

// ── Start node ────────────────────────────────────────────────────────────────

interface StartNodeProps {
  selected: boolean;
  onSelect: () => void;
  /** Keyboard cursor highlight (data-graph-cursor), driven by the graph shortcuts. */
  cursor?: boolean;
}

const StartNode = memo(function StartNode({ selected, onSelect, cursor }: StartNodeProps) {
  return (
    <div className={`story-start-node${selected ? " selected" : ""}`}>
      <button
        type="button"
        className={`story-start-btn${selected ? " selected" : ""}`}
        data-node="start"
        data-graph-cursor={cursor ? "true" : undefined}
        onClick={onSelect}
        aria-pressed={selected}
        title="Story start"
      >
        <Play size={22} fill="currentColor" aria-hidden />
      </button>
      <span className="story-start-label">Start</span>
    </div>
  );
});

// ── Main StoryGraph component ─────────────────────────────────────────────────

export type StorySelection =
  | { type: "start" }
  | { type: "step"; index: number };

export interface StoryGraphProps {
  story: StoryDetail;
  selection: StorySelection;
  onSelectStart: () => void;
  onSelectStep: (index: number) => void;
  onStoryChange: (updated: StoryDetail) => void;
  /**
   * Called on Ctrl+D when the start node is selected: the story graph's own
   * graph-level description lives in the story description sidebar.
   */
  onEditStoryDescription?: () => void;
  /**
   * Called on Ctrl+D when a step is selected: starts editing the step
   * artifact's markdown in the artifact sidebar.
   */
  onEditStepArtifact?: () => void;
  /** Called on Ctrl+D when a candidate node is cursor-selected. */
  onAddCandidateStep?: (slug: string) => void;
}

/**
 * Keyboard cursor over the story graph's node row. Columns mirror the layout:
 * "start"/"prev" on the left, the focused step in the middle, and either the
 * next step or the candidate list on the right. Candidates are addressed by
 * their artifact slug; step columns by their step index.
 */
export type StoryCursor =
  | { col: "start" }
  | { col: "prev"; index: number }
  | { col: "focus" }
  | { col: "next"; index: number }
  | { col: "candidate"; slug: string }
  | { col: "add" };

export interface StoryCursorContext {
  selectionType: StorySelection["type"];
  prevIndex: number | null;
  hasFocus: boolean;
  nextIndex: number | null;
  candidateSlugs: readonly string[];
  canAddStep: boolean;
}

export function resolveStoryCursor(cursor: StoryCursor | null, ctx: StoryCursorContext): StoryCursor | null {
  if (cursor) {
    switch (cursor.col) {
      case "start":
        if (ctx.prevIndex === null) return cursor;
        break;
      case "prev":
        if (ctx.prevIndex === cursor.index) return cursor;
        break;
      case "focus":
        if (ctx.hasFocus) return cursor;
        break;
      case "next":
        if (ctx.nextIndex === cursor.index) return cursor;
        break;
      case "candidate":
        if (ctx.nextIndex === null && ctx.candidateSlugs.includes(cursor.slug)) return cursor;
        break;
      case "add":
        if (ctx.nextIndex === null && ctx.candidateSlugs.length === 0 && ctx.canAddStep) return cursor;
        break;
    }
  }
  if (ctx.selectionType === "start" && ctx.prevIndex === null) return { col: "start" };
  if (ctx.hasFocus) return { col: "focus" };
  return null;
}

export function moveStoryCursor(
  cursor: StoryCursor | null,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
  ctx: StoryCursorContext,
): StoryCursor | null {
  const cur = resolveStoryCursor(cursor, ctx);
  if (!cur) return cur;

  if (key === "ArrowLeft") {
    if (cur.col === "next" || cur.col === "candidate" || cur.col === "add") {
      return ctx.hasFocus ? { col: "focus" } : cur;
    }
    if (cur.col === "focus") return ctx.prevIndex !== null ? { col: "prev", index: ctx.prevIndex } : { col: "start" };
    return cur;
  }

  if (key === "ArrowRight") {
    if (cur.col === "start" || cur.col === "prev") return ctx.hasFocus ? { col: "focus" } : cur;
    if (cur.col === "focus") {
      if (ctx.nextIndex !== null) return { col: "next", index: ctx.nextIndex };
      if (ctx.candidateSlugs.length > 0) return { col: "candidate", slug: ctx.candidateSlugs[0]! };
      if (ctx.canAddStep) return { col: "add" };
    }
    return cur;
  }

  if (cur.col === "candidate") {
    const idx = ctx.candidateSlugs.indexOf(cur.slug);
    if (idx < 0) return cur;
    const nextIdx = key === "ArrowUp" ? Math.max(0, idx - 1) : Math.min(ctx.candidateSlugs.length - 1, idx + 1);
    return nextIdx === idx ? cur : { col: "candidate", slug: ctx.candidateSlugs[nextIdx]! };
  }

  return cur;
}

export function StoryGraph({ story, selection, onSelectStart, onSelectStep, onStoryChange, onEditStoryDescription, onEditStepArtifact, onAddCandidateStep }: StoryGraphProps) {
  const { bySlug } = useData();
  const toast = useToast();
  const graphRef = useRef<HTMLDivElement>(null);
  const [removeTarget, setRemoveTarget] = useState<number | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [pickingStart, setPickingStart] = useState(false);
  const [pickingNext, setPickingNext] = useState(false);
  const [addingBusy, setAddingBusy] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [cursor, setCursor] = useState<StoryCursor | null>(null);

  const focusStep = selection.type === "step" ? selection.index : null;

  // Every parent render hands us a fresh `story` object (StoryView keeps its
  // detail in state and replaces it after any mutation). Derive the pieces we
  // feed into child props from content signatures so the identities survive
  // unchanged story objects — otherwise memoized rows would re-render anyway.
  const storyRef = useRef(story);
  storyRef.current = story;

  const stepSig = (s: StoryStep) => `${s.index}\u0002${s.artifactSlug}\u0002${s.content}`;
  const steps = useStableList(story.steps, (s) => String(s.index), stepSig);

  const storySig = useMemo(
    () => `${story.id}\u0002${story.name}\u0002${story.category}\u0002${story.content}`,
    [story.id, story.name, story.category, story.content],
  );

  // Identity-stable story detail: same object while id/name/category/content
  // are unchanged, only the steps array replaced when step content changed.
  const stableStory = useSignatureMemo(
    `${storySig}\u0004${steps.map(stepSig).join("\u0001")}`,
    () => ({ ...storyRef.current, steps }),
  );

  // Derive the three displayed positions from the step list + focused index.
  const { prevStep, currentStep, nextStep } = useMemo(() => {
    if (steps.length === 0) return { prevStep: null, currentStep: null, nextStep: null };
    const idx = focusStep ?? steps[0]!.index;
    const current = steps.find((s) => s.index === idx) ?? steps[0]!;
    const currentPos = steps.indexOf(current);
    const prev = currentPos > 0 ? steps[currentPos - 1]! : null;
    const next = currentPos < steps.length - 1 ? steps[currentPos + 1]! : null;
    return { prevStep: prev, currentStep: current, nextStep: next };
  }, [steps, focusStep]);

  // The focused artifact — needed to show candidates.
  const focusedArtifact = currentStep ? bySlug.get(currentStep.artifactSlug) ?? null : null;

  // Outgoing neighbors of the focused artifact (for candidate display when no next step).
  const candidatesSig = useMemo(() => {
    if (!focusedArtifact || nextStep) return "";
    return focusedArtifact.relationships
      .filter((r) => r.direction === "outgoing" && r.exists)
      .map((r) => {
        const target = bySlug.get(r.slug);
        return target
          ? `${r.slug}\u0002${r.label}\u0002${target.name}\u0002${target.type}\u0002${target.version}`
          : "";
      })
      .filter(Boolean)
      .join("\u0001");
  }, [focusedArtifact, nextStep, bySlug]);

  const candidates = useSignatureMemo(candidatesSig, () => {
    if (!focusedArtifact || nextStep) return [] as { artifact: ArtifactSummary; label: string }[];
    return focusedArtifact.relationships
      .filter((r) => r.direction === "outgoing" && r.exists)
      .map((r) => ({ artifact: bySlug.get(r.slug), label: r.label }))
      .filter((c): c is { artifact: ArtifactSummary; label: string } => c.artifact !== undefined);
  });

  // Edge labels: the relationship label between two consecutive step artifacts, if any.
  // The link may live on either artifact (outgoing on the source, incoming on the target).
  const prevLabel = useMemo(
    () => (prevStep && currentStep ? edgeLabel(bySlug, prevStep.artifactSlug, currentStep.artifactSlug) : ""),
    [bySlug, prevStep, currentStep],
  );
  const nextLabel = useMemo(
    () => (currentStep && nextStep ? edgeLabel(bySlug, currentStep.artifactSlug, nextStep.artifactSlug) : ""),
    [bySlug, currentStep, nextStep],
  );

  // On first load: if no steps, show picker immediately.
  useEffect(() => {
    if (steps.length === 0) setPickingStart(true);
    if (steps.length > 0) setIsLoaded(true);
  }, [story.id]); // only on story change, not on every step add

  const stepsRef = useRef(steps);
  stepsRef.current = steps;

  // ── Stable callbacks ──────────────────────────────────────────────────────
  // `story`/`onStoryChange` identities change on every parent state update, so
  // read them through refs; the emitted handlers below then stay referentially
  // equal for the whole session and don't break the memoized rows.

  const onStoryChangeRef = useRef(onStoryChange);
  onStoryChangeRef.current = onStoryChange;
  const onSelectStepRef = useRef(onSelectStep);
  onSelectStepRef.current = onSelectStep;
  const onSelectStartRef = useRef(onSelectStart);
  onSelectStartRef.current = onSelectStart;
  const onEditStoryDescriptionRef = useRef(onEditStoryDescription);
  onEditStoryDescriptionRef.current = onEditStoryDescription;
  const onEditStepArtifactRef = useRef(onEditStepArtifact);
  onEditStepArtifactRef.current = onEditStepArtifact;
  const onAddCandidateStepRef = useRef(onAddCandidateStep);
  onAddCandidateStepRef.current = onAddCandidateStep;
  const candidatesRef = useRef(candidates);
  candidatesRef.current = candidates;
  const selectionTypeRef = useRef(selection.type);
  selectionTypeRef.current = selection.type;

  // Ref into the focused step's inline description editor (Enter / Ctrl+D target).
  const focusDescRef = useRef<MarkdownDescriptionHandle>(null);
  const addStepBtnRef = useRef<HTMLButtonElement>(null);

  const cursorCtx = useMemo<StoryCursorContext>(
    () => ({
      selectionType: selection.type,
      prevIndex: prevStep?.index ?? null,
      hasFocus: currentStep !== null,
      nextIndex: nextStep?.index ?? null,
      candidateSlugs: nextStep ? [] : candidates.map((c) => c.artifact.slug),
      canAddStep: nextStep === null && candidates.length === 0 && !addingBusy,
    }),
    [selection.type, prevStep, currentStep, nextStep, candidates, addingBusy],
  );
  const effectiveCursor = useMemo(() => resolveStoryCursor(cursor, cursorCtx), [cursor, cursorCtx]);

  const cursorCtxRef = useRef(cursorCtx);
  cursorCtxRef.current = cursorCtx;
  const effectiveCursorRef = useRef(effectiveCursor);
  effectiveCursorRef.current = effectiveCursor;
  const currentStepRef = useRef(currentStep);
  currentStepRef.current = currentStep;
  const modalOpenRef = useRef(false);
  modalOpenRef.current = pickingStart || pickingNext || removeTarget !== null;

  // Reset keyboard cursor when switching stories or changing selection.
  useEffect(() => {
    setCursor(null);
  }, [story.id, selection.type, focusStep]);

  // Keep keyboard-selected nodes (e.g. long candidate lists) scrolled into view.
  useEffect(() => {
    if (!cursor) return;
    graphRef.current?.querySelector<HTMLElement>("[data-graph-cursor='true']")?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const handleAddFirstStep = useCallback(async (slug: string) => {
    setPickingStart(false);
    setAddingBusy(true);
    try {
      const step = await api.addStep({ storyId: storyRef.current.id, artifactSlug: slug });
      onStoryChangeRef.current({ ...storyRef.current, steps: [step] });
      onSelectStepRef.current(step.index);
    } catch (err) {
      toast.error(errorMessage(err));
      setPickingStart(true);
    } finally {
      setAddingBusy(false);
    }
  }, [toast]);

  const handleAddNextStep = useCallback(async (slug: string) => {
    setPickingNext(false);
    setAddingBusy(true);
    try {
      const step = await api.addStep({ storyId: storyRef.current.id, artifactSlug: slug });
      onStoryChangeRef.current({ ...storyRef.current, steps: [...stepsRef.current, step] });
      onSelectStepRef.current(step.index);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAddingBusy(false);
    }
  }, [toast]);

  const handleAddNextStepRef = useRef(handleAddNextStep);
  handleAddNextStepRef.current = handleAddNextStep;

  // ── Keyboard navigation ───────────────────────────────────────────────────
  // Mirrors the artifact graph shortcuts:
  //   - Arrow keys move the cursor across start/prev, focus, and next/candidates
  //   - Enter on a neighbor moves it into focus (or adds a candidate step);
  //     Enter on the focused step starts editing its description
  //   - Ctrl/Cmd+D on the focused step starts editing its artifact markdown in
  //     the artifact sidebar; when the start icon is selected, it starts editing
  //     the story description in the story sidebar; on a neighbor, it focuses it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (stepsRef.current.length === 0 || modalOpenRef.current) return;

      const active = document.activeElement;
      const tag = (active as HTMLElement | null)?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (active as HTMLElement | null)?.isContentEditable
      ) {
        return;
      }
      if (
        active instanceof HTMLElement &&
        active.closest?.(".sidebar, .mdd-editor-box, .md-editor, .story-picker-overlay, dialog, .md-dialog, .cs-overlay, .menu, [role='menu']")
      ) {
        return;
      }

      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const next = moveStoryCursor(
          effectiveCursorRef.current,
          e.key as "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
          cursorCtxRef.current,
        );
        setCursor(next);
        if (next?.col === "add") addStepBtnRef.current?.focus();
        else graphRef.current?.focus();
        return;
      }

      const cur = effectiveCursorRef.current;
      if (!cur) return;

      if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        // Don't hijack Enter when a non-node button or link has keyboard focus.
        if (
          active instanceof HTMLElement &&
          (active.tagName === "BUTTON" || active.tagName === "A" || active.getAttribute("role") === "button") &&
          !active.matches("[data-node], .story-candidate-node")
        ) {
          return;
        }
        e.preventDefault();
        switch (cur.col) {
          case "start":
            if (selectionTypeRef.current !== "start") onSelectStartRef.current();
            break;
          case "prev":
          case "next":
            onSelectStepRef.current(cur.index);
            break;
          case "focus":
            if (selectionTypeRef.current === "start") {
              const step = currentStepRef.current;
              if (step) onSelectStepRef.current(step.index);
            } else {
              focusDescRef.current?.startEditing();
            }
            break;
          case "candidate":
            if (onAddCandidateStepRef.current) onAddCandidateStepRef.current(cur.slug);
            else void handleAddNextStepRef.current(cur.slug);
            break;
          case "add":
            setPickingNext(true);
            break;
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        switch (cur.col) {
          case "start":
            if (selectionTypeRef.current === "start") onEditStoryDescriptionRef.current?.();
            else onSelectStartRef.current();
            break;
          case "prev":
          case "next":
            onSelectStepRef.current(cur.index);
            break;
          case "focus":
            if (selectionTypeRef.current === "step") {
              onEditStepArtifactRef.current?.();
            } else {
              const step = currentStepRef.current;
              if (step) onSelectStepRef.current(step.index);
            }
            break;
          case "candidate":
            if (onAddCandidateStepRef.current) onAddCandidateStepRef.current(cur.slug);
            else void handleAddNextStepRef.current(cur.slug);
            break;
        }
        return;
      }

      if ((e.key === "Delete" || e.key === "Backspace") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (cur.col === "focus" && currentStepRef.current) {
          e.preventDefault();
          setRemoveTarget(currentStepRef.current.index);
        } else if (cur.col === "prev" || cur.col === "next") {
          e.preventDefault();
          setRemoveTarget(cur.index);
        }
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleRemoveConfirm = useCallback(async () => {
    if (removeTarget === null) return;
    setRemoveBusy(true);
    try {
      await api.removeStep({ storyId: storyRef.current.id, step: removeTarget });
      const remaining = stepsRef.current.filter((s) => s.index < removeTarget);
      onStoryChangeRef.current({ ...storyRef.current, steps: remaining });
      // Move selection to start if no steps remain, otherwise last remaining step.
      const last = remaining[remaining.length - 1];
      if (last) onSelectStepRef.current(last.index); else onSelectStartRef.current();
      setRemoveTarget(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemoveBusy(false);
    }
  }, [removeTarget, toast]);

  const handleStepSaved = useCallback((stepIndex: number, content: string) => {
    const updatedSteps = stepsRef.current.map((s) => (s.index === stepIndex ? { ...s, content } : s));
    onStoryChangeRef.current({ ...storyRef.current, steps: updatedSteps });
  }, []);

  // Per-position remove/select callbacks, allocated once per rendered position
  // (not per render) so the memoized header/node rows keep their props stable.
  const removePrev = useMemo(() => (prevStep ? () => setRemoveTarget(prevStep.index) : null), [prevStep]);
  const removeCurrent = useMemo(() => (currentStep ? () => setRemoveTarget(currentStep.index) : null), [currentStep]);
  const removeNext = useMemo(() => (nextStep ? () => setRemoveTarget(nextStep.index) : null), [nextStep]);
  const selectPrev = useMemo(() => (prevStep ? () => onSelectStepRef.current(prevStep.index) : undefined), [prevStep]);
  // While the start node is selected, focusStep is null and the graph centers
  // step 1. Clicking that node must select the step it shows.
  const selectCurrent = useMemo(
    () => (focusStep === null && currentStep ? () => onSelectStepRef.current(currentStep.index) : undefined),
    [focusStep, currentStep],
  );
  const selectNext = useMemo(() => (nextStep ? () => onSelectStepRef.current(nextStep.index) : undefined), [nextStep]);
  const savedPrev = useMemo(() => (prevStep ? (c: string) => handleStepSaved(prevStep.index, c) : undefined), [prevStep, handleStepSaved]);
  const savedCurrent = useMemo(() => (currentStep ? (c: string) => handleStepSaved(currentStep.index, c) : undefined), [currentStep, handleStepSaved]);
  const savedNext = useMemo(() => (nextStep ? (c: string) => handleStepSaved(nextStep.index, c) : undefined), [nextStep, handleStepSaved]);
  const pickCandidate = useCallback((slug: string) => void handleAddNextStep(slug), [handleAddNextStep]);
  const closeStartPicker = useCallback(() => setPickingStart(false), []);
  const closeNextPicker = useCallback(() => setPickingNext(false), []);
  const openNextPicker = useCallback(() => setPickingNext(true), []);
  const openStartPicker = useCallback(() => setPickingStart(true), []);
  const closeConfirm = useCallback(() => setRemoveTarget(null), []);
  const confirmRemove = useCallback(() => void handleRemoveConfirm(), [handleRemoveConfirm]);

  if (steps.length === 0) {
    return (
      <>
        <div className="story-graph story-graph-empty" ref={graphRef}>
          <div className="story-empty-msg">
            {addingBusy ? (
              <span className="muted">Adding first step…</span>
            ) : (
              <>
                <p className="muted">This story has no steps yet.</p>
                <button type="button" className="btn primary" onClick={openStartPicker}>
                  <Plus size={18} aria-hidden /> Pick starting artifact
                </button>
              </>
            )}
          </div>
        </div>
        {pickingStart && (
          <ArtifactPicker
            title="Pick the starting artifact"
            onPick={(slug) => void handleAddFirstStep(slug)}
            onClose={closeStartPicker}
          />
        )}
      </>
    );
  }

  const prevArtifact = prevStep ? bySlug.get(prevStep.artifactSlug) ?? null : null;
  const nextArtifact = nextStep ? bySlug.get(nextStep.artifactSlug) ?? null : null;
  const removedCount = stableStory.steps.filter((s) => s.index >= (removeTarget ?? 0)).length;

  // The left column shows the Start node when focused on step 1 (no prev step).
  const showStart = !prevStep;

  return (
    <>
      <div className="story-graph" ref={graphRef} tabIndex={-1} aria-label="Story graph">
        {/* Header row: step badges / candidates heading */}
        <div className="story-row story-head-row">
          <div className="story-cell in">
            {prevStep && <StepHeader step={prevStep} onRemove={removePrev ?? undefined} />}
          </div>
          <div className="story-cell focus">
            {currentStep && <StepHeader step={currentStep} onRemove={removeCurrent ?? undefined} />}
          </div>
          <div className="story-cell out">
            {nextStep ? (
              <StepHeader step={nextStep} onRemove={removeNext ?? undefined} />
            ) : candidates.length > 0 ? (
              <div className="story-candidates-header">
                <span className="story-candidates-label">Choose next step</span>
                <button
                  type="button"
                  className="btn ghost icon"
                  title="Pick from all artifacts"
                  onClick={openNextPicker}
                >
                  <Plus size={16} />
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {/* Node row: start / prev step → focused step → next step or candidates */}
        <div className="story-row story-node-row">
          <div className="story-cell in">
            {prevStep && prevArtifact ? (
              <StepNode
                artifact={prevArtifact}
                role="prev"
                onFocus={selectPrev}
                cursor={effectiveCursor?.col === "prev" && effectiveCursor.index === prevStep.index}
              />
            ) : (
              <StartNode
                selected={selection.type === "start"}
                onSelect={onSelectStart}
                cursor={effectiveCursor?.col === "start"}
              />
            )}
          </div>
          <div className="story-cell focus">
            {currentStep && focusedArtifact ? (
              <StepNode
                artifact={focusedArtifact}
                role="focus"
                onFocus={selection.type === "start" ? selectCurrent : undefined}
                cursor={effectiveCursor?.col === "focus"}
              />
            ) : null}
          </div>
          <div className="story-cell out">
            {nextStep && nextArtifact ? (
              <StepNode
                artifact={nextArtifact}
                role="next"
                onFocus={selectNext}
                cursor={effectiveCursor?.col === "next" && effectiveCursor.index === nextStep.index}
              />
            ) : candidates.length > 0 ? (
              <div className="story-candidates">
                {candidates.map(({ artifact, label }) => (
                  <CandidateNode
                    key={artifact.slug}
                    artifact={artifact}
                    label={label}
                    onPick={pickCandidate}
                    cursor={effectiveCursor?.col === "candidate" && effectiveCursor.slug === artifact.slug}
                  />
                ))}
              </div>
            ) : (
              <div className="story-no-candidates">
                <span className="none">End of story</span>
                <button
                  ref={addStepBtnRef}
                  type="button"
                  className="btn ghost"
                  data-graph-cursor={effectiveCursor?.col === "add" ? "true" : undefined}
                  disabled={addingBusy}
                  onClick={openNextPicker}
                >
                  <Plus size={16} aria-hidden /> Add step
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Description row: descriptions for prev, focus and next steps */}
        <div className="story-row story-desc-row">
          <div className="story-cell in">
            {prevStep && prevArtifact ? (
              <StepDesc step={prevStep} storyId={stableStory.id} editable={false} onSaved={savedPrev ?? undefined} />
            ) : null}
          </div>
          <div className="story-cell focus">
            {currentStep && focusedArtifact ? (
              <StepDesc step={currentStep} storyId={stableStory.id} editable onSaved={savedCurrent!} descRef={focusDescRef} />
            ) : null}
          </div>
          <div className="story-cell out">
            {nextStep && nextArtifact ? (
              <StepDesc step={nextStep} storyId={stableStory.id} editable={false} onSaved={savedNext ?? undefined} />
            ) : null}
          </div>
        </div>
        {graphRef.current && <EdgeLayer
          graphEl={graphRef.current}
          showStart={showStart}
          prevSlug={prevStep?.artifactSlug ?? null}
          focusSlug={currentStep?.artifactSlug ?? ""}
          nextSlug={nextStep?.artifactSlug ?? (candidates.length > 0 ? candidates[0]!.artifact.slug : null)}
          prevLabel={prevLabel}
          nextLabel={nextLabel}
        />}
      </div>

      {pickingNext && focusedArtifact && (
        <ArtifactPicker
          title="Pick the next artifact"
          candidatesOf={candidates.length > 0 ? focusedArtifact : undefined}
          onPick={(slug) => void handleAddNextStep(slug)}
          onClose={closeNextPicker}
        />
      )}

      {removeTarget !== null && (
        <ConfirmDialog
          title="Remove step"
          confirmLabel="Remove"
          danger
          busy={removeBusy}
          onConfirm={confirmRemove}
          onClose={closeConfirm}
        >
          <p>
            This will remove step {removeTarget} and all following steps ({removedCount} step
            {removedCount === 1 ? "" : "s"} total). This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

// Relationship label between two consecutive step artifacts: the outgoing link on
// the source artifact wins, else the incoming link on the target.
function edgeLabel(bySlug: ReadonlyMap<string, ArtifactSummary>, fromSlug: string, toSlug: string): string {
  const a = bySlug.get(fromSlug);
  const b = bySlug.get(toSlug);
  const out = a?.relationships.find((r) => r.slug === toSlug && r.direction === "outgoing" && r.exists);
  if (out?.label) return out.label;
  const inc = b?.relationships.find((r) => r.slug === fromSlug && r.direction === "incoming" && r.exists);
  return inc?.label ?? "";
}
