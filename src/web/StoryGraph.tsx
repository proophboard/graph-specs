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
import { AlertTriangle, Check, ChevronDown, Flag, GitBranch, GitMerge, Play, Plus, Trash2, X } from "lucide-react";
import type { ArtifactSummary, StoryBranch, StoryDetail, StoryStep } from "../shared/types";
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
  branchLabel?: string;
  onRemove?: () => void;
}

const StepHeader = memo(function StepHeader({ step, branchLabel, onRemove }: StepHeaderProps) {
  return (
    <div className="story-step-badge">
      <span className="story-step-index">
        {branchLabel ? `${branchLabel} · ` : ""}Step {step.index}
      </span>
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
        await api.updateStep({ storyId, step: step.index, content, branch: step.branch });
        onSaved?.(content);
      } catch (err) {
        toast.error(errorMessage(err));
        throw err; // MarkdownDescription marks the draft as "Not saved" and keeps it open.
      }
    },
    [storyId, step.branch, step.index, onSaved, toast],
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
  artifact: ArtifactSummary | null;
  /** Slug shown when the referenced artifact no longer exists (deleted/missing). */
  fallbackSlug?: string;
  role: "prev" | "focus" | "next";
  /** Overrides `data-node` (e.g. "join-prev" so EdgeLayer draws an extra incoming edge). */
  dataNode?: string;
  /** Optional edge label exposed as `data-edge-label` for extra join edges. */
  edgeLabel?: string;
  onFocus?: () => void;
  /** Keyboard cursor highlight (data-graph-cursor), driven by the graph shortcuts. */
  cursor?: boolean;
}

const StepNode = memo(function StepNode({ artifact, fallbackSlug, role, dataNode, edgeLabel: edgeLabelProp, onFocus, cursor }: StepNodeProps) {
  const { typeFor } = useData();
  const size = role === "focus" ? 44 : 32;
  // The focus node is clickable when the graph focus was derived (start selected)
  // rather than chosen by the user — clicking it then selects that step.
  const isClickable = !!onFocus;

  if (!artifact) {
    const slug = fallbackSlug ?? "unknown";
    return (
      <button
        type="button"
        className={`node missing${role === "focus" ? " focus" : ""}${isClickable ? " story-step-clickable" : ""}`}
        data-node={dataNode ?? role}
        data-color="destructive"
        data-dangling="true"
        data-edge-label={edgeLabelProp || undefined}
        data-graph-cursor={cursor ? "true" : undefined}
        onClick={isClickable ? onFocus : undefined}
        disabled={!isClickable}
        aria-current={role === "focus" && !isClickable ? "true" : undefined}
        title={`Artifact "${slug}" no longer exists (deleted or moved)`}
      >
        <span className={`story-missing-badge${size === 44 ? " lg" : ""}`} aria-hidden>
          <AlertTriangle size={size === 44 ? 22 : 16} />
        </span>
        <span className="text">
          <span className="n mono">{slug}</span>
          <span className="node-meta">
            <span className="story-missing-chip">Missing artifact</span>
          </span>
        </span>
      </button>
    );
  }

  const type = typeFor(artifact.type);
  const color = type?.color ?? "gray-400";

  return (
    <button
      type="button"
      className={`node${role === "focus" ? " focus" : ""}${isClickable ? " story-step-clickable" : ""}`}
      style={colorVars(color)}
      data-node={dataNode ?? role}
      data-color={color}
      data-edge-label={edgeLabelProp || undefined}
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
  /** Palette tokens; the edge fades from the source color to the target color. "primary" = story start, "destructive" = missing artifact. */
  from: string;
  to: string;
  dangling: boolean;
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
  joinPrevSig: string;
  focusSlug: string;
  nextSlug: string | null;
  branchNextSig: string;
  prevLabel: string;
  nextLabel: string;
  /** When true, draws an edge from the focused step to the finish node. */
  isFinish: boolean;
}

const EdgeLayer = memo(function EdgeLayer({
  graphEl,
  showStart,
  prevSlug,
  joinPrevSig,
  focusSlug,
  nextSlug,
  branchNextSig,
  prevLabel,
  nextLabel,
  isFinish,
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
      const focusDangling = focusEl.dataset.dangling === "true";
      const focusColor = focusDangling ? "destructive" : tokenOf(focusEl.dataset.color ?? "");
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
        const leftDangling = !showStart && leftEl.dataset.dangling === "true";
        out.push({
          key: showStart ? "start" : "prev",
          d: `M ${sx} ${lcy} C ${mid} ${lcy}, ${mid} ${fcy}, ${ex} ${fcy}`,
          from: showStart ? "primary" : leftDangling ? "destructive" : tokenOf(leftEl.dataset.color ?? ""),
          to: focusColor,
          dangling: leftDangling || focusDangling,
          x1: sx,
          x2: ex,
          label: showStart ? "" : prevLabel,
          lx: mid,
          ly: (lcy + fcy) / 2,
        });
      }

      // Extra incoming edges from branch steps that join into the focused step.
      const joinPrevEls = el.querySelectorAll<HTMLElement>("[data-node='join-prev']");
      joinPrevEls.forEach((jEl, i) => {
        const lc = jEl.getBoundingClientRect();
        const lcy = lc.top + lc.height / 2 - box.top;
        const sx = lc.right - box.left;
        const ex = fcLeft - 2;
        const mid = (sx + ex) / 2;
        const jDangling = jEl.dataset.dangling === "true";
        out.push({
          key: `join-prev-${i}`,
          d: `M ${sx} ${lcy} C ${mid} ${lcy}, ${mid} ${fcy}, ${ex} ${fcy}`,
          from: jDangling ? "destructive" : tokenOf(jEl.dataset.color ?? ""),
          to: focusColor,
          dangling: jDangling || focusDangling,
          x1: sx,
          x2: ex,
          label: jEl.dataset.edgeLabel ?? "",
          lx: mid,
          ly: (lcy + fcy) / 2,
        });
      });

      // Right edge: focus → next step, join target, or first candidate.
      if (nextSlug) {
        const nextEl = el.querySelector<HTMLElement>("[data-node='next'], .story-candidate-node");
        if (nextEl) {
          const nc = nextEl.getBoundingClientRect();
          const ncy = nc.top + nc.height / 2 - box.top;
          const sx = fcRight;
          const ex = nc.left - box.left - 2;
          const mid = (sx + ex) / 2;
          const nextDangling = nextEl.dataset.dangling === "true";
          out.push({
            key: "next",
            d: `M ${sx} ${fcy} C ${mid} ${fcy}, ${mid} ${ncy}, ${ex} ${ncy}`,
            from: focusColor,
            to: nextDangling ? "destructive" : tokenOf(nextEl.dataset.color ?? ""),
            dangling: focusDangling || nextDangling,
            x1: sx,
            x2: ex,
            label: nextLabel,
            lx: mid,
            ly: (fcy + ncy) / 2,
          });
        }
      }

      // Extra outgoing edges from the focused step to branches that fork here.
      const branchNextEls = el.querySelectorAll<HTMLElement>("[data-node='branch-next']");
      branchNextEls.forEach((bEl, i) => {
        const nc = bEl.getBoundingClientRect();
        const ncy = nc.top + nc.height / 2 - box.top;
        const sx = fcRight;
        const ex = nc.left - box.left - 2;
        const mid = (sx + ex) / 2;
        const bDangling = bEl.dataset.dangling === "true";
        out.push({
          key: `branch-next-${i}`,
          d: `M ${sx} ${fcy} C ${mid} ${fcy}, ${mid} ${ncy}, ${ex} ${ncy}`,
          from: focusColor,
          to: bDangling ? "destructive" : tokenOf(bEl.dataset.color ?? ""),
          dangling: focusDangling || bDangling,
          x1: sx,
          x2: ex,
          label: bEl.dataset.edgeLabel ?? "",
          lx: mid,
          ly: (fcy + ncy) / 2,
        });
      });

      // Right edge to finish node.
      if (isFinish) {
        const finishEl = el.querySelector<HTMLElement>("[data-node='finish']");
        if (finishEl) {
          const nc = finishEl.getBoundingClientRect();
          const ncy = nc.top + nc.height / 2 - box.top;
          const sx = fcRight;
          const ex = nc.left - box.left - 2;
          const mid = (sx + ex) / 2;
          out.push({
            key: "finish",
            d: `M ${sx} ${fcy} C ${mid} ${fcy}, ${mid} ${ncy}, ${ex} ${ncy}`,
            from: focusColor,
            to: "primary",
            dangling: focusDangling,
            x1: sx,
            x2: ex,
            label: "",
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
      "[data-node='join-prev']",
      "[data-node='next']",
      "[data-node='branch-next']",
      "[data-node='finish']",
      ".story-candidate-node",
    ];
    for (const sel of nodeSelectors) {
      el.querySelectorAll<HTMLElement>(sel).forEach((node) => observer.observe(node));
    }
    return () => {
      observer.disconnect();
      mutationObserver.disconnect();
    };
  }, [graphEl, showStart, prevSlug, joinPrevSig, focusSlug, nextSlug, branchNextSig, prevLabel, nextLabel, isFinish]);

  return (
    <>
      <svg className="edges" width="100%" height="100%" aria-hidden>
        <defs>
          {edges.map((e, i) => {
            const stopColor = (token: string) =>
              token === "primary"
                ? "hsl(var(--primary))"
                : token === "destructive"
                  ? "hsl(var(--destructive))"
                  : `hsl(var(--type-${token}))`;
            return (
              <g key={e.key}>
                <linearGradient id={`sg-edge-${i}`} gradientUnits="userSpaceOnUse" x1={e.x1} x2={e.x2} y1="0" y2="0">
                  <stop offset="0" style={{ stopColor: stopColor(e.from) }} />
                  <stop offset="1" style={{ stopColor: stopColor(e.to) }} />
                </linearGradient>
                <marker id={`sg-arrow-${i}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
                  <path d="M 0 0 L 10 5 L 0 10 z" style={{ fill: stopColor(e.to) }} />
                </marker>
              </g>
            );
          })}
        </defs>
        {edges.map((e, i) => (
          <path
            key={e.key}
            d={e.d}
            className={e.dangling ? "dangling" : undefined}
            stroke={`url(#sg-edge-${i})`}
            markerEnd={`url(#sg-arrow-${i})`}
            style={{ color: e.to === "destructive" ? "hsl(var(--destructive))" : `hsl(var(--type-${e.to}))` }}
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

// ── Finish node ───────────────────────────────────────────────────────────────

interface FinishNodeProps {
  selected: boolean;
  onSelect: () => void;
  /** Keyboard cursor highlight (data-graph-cursor), driven by the graph shortcuts. */
  cursor?: boolean;
  /** Called when the user removes the finish flag to reopen the story. */
  onUnfinish?: () => void;
}

const FinishNode = memo(function FinishNode({ selected, onSelect, cursor, onUnfinish }: FinishNodeProps) {
  return (
    <div className={`story-finish-node${selected ? " selected" : ""}`}>
      <button
        type="button"
        className={`story-finish-btn${selected ? " selected" : ""}`}
        data-node="finish"
        data-graph-cursor={cursor ? "true" : undefined}
        onClick={onSelect}
        aria-pressed={selected}
        title="Story finish"
      >
        <Flag size={22} fill="currentColor" aria-hidden />
      </button>
      <span className="story-finish-label">Finish</span>
      {selected && onUnfinish && (
        <button
          type="button"
          className="btn ghost story-finish-reopen-btn"
          onClick={onUnfinish}
          title="Reopen story"
        >
          <Trash2 size={13} aria-hidden /> Reopen
        </button>
      )}
    </div>
  );
});

// ── Main StoryGraph component ─────────────────────────────────────────────────

export type StorySelection =
  | { type: "start" }
  | { type: "step"; branch: string; index: number }
  | { type: "finish"; branch: string; index: number };

export interface StoryGraphProps {
  story: StoryDetail;
  selection: StorySelection;
  /** Branch path currently followed through fork points ("" = main path). */
  followedBranch: string;
  onSelectStart: () => void;
  onSelectStep: (branch: string, index: number) => void;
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
  /** Called when the user selects the finish flag node. */
  onSelectFinish?: (branch: string, index: number) => void;
  /** Called when the user removes the finish flag (reopens the story). */
  onUnfinish?: () => void;
}

/**
 * Keyboard cursor over the story graph's node row. Columns mirror the layout:
 * "start"/"prev" on the left, the focused step in the middle, and either the
 * next step or the candidate list on the right. Candidates are addressed by
 * their artifact slug; step columns by branch path + step index.
 */
export type StoryCursor =
  | { col: "start" }
  | { col: "prev"; branch: string; index: number }
  | { col: "joinPrev"; branch: string; index: number }
  | { col: "removeJoinPrev"; branch: string; index: number }
  | { col: "focus" }
  | { col: "next"; branch: string; index: number }
  | { col: "removeJoinNext" }
  | { col: "branch"; branch: string }
  | { col: "removeBranch"; branch: string }
  | { col: "candidate"; slug: string }
  | { col: "createBranch" }
  | { col: "add" }
  | { col: "join" }
  | { col: "finish" }
  | { col: "markFinish" };

export interface StoryCursorContext {
  selectionType: StorySelection["type"];
  prevStep: StoryStep | null;
  joinedPrevSteps: StoryStep[];
  hasFocus: boolean;
  nextStep: StoryStep | null;
  joinNextStep: StoryStep | null;
  branchStarts: StoryStep[];
  candidateSlugs: readonly string[];
  canBranch: boolean;
  canAddStep: boolean;
  canJoin: boolean;
}

function leftColumnItems(ctx: StoryCursorContext): StoryCursor[] {
  const items: StoryCursor[] = [];
  if (ctx.prevStep) items.push({ col: "prev", branch: ctx.prevStep.branch, index: ctx.prevStep.index });
  else items.push({ col: "start" });
  for (const s of ctx.joinedPrevSteps) {
    items.push({ col: "joinPrev", branch: s.branch, index: s.index });
    items.push({ col: "removeJoinPrev", branch: s.branch, index: s.index });
  }
  if (ctx.canJoin) items.push({ col: "join" });
  return items;
}

function rightColumnItems(ctx: StoryCursorContext): StoryCursor[] {
  const items: StoryCursor[] = [];
  if (ctx.nextStep) {
    items.push({ col: "next", branch: ctx.nextStep.branch, index: ctx.nextStep.index });
    for (const s of ctx.branchStarts) {
      items.push({ col: "branch", branch: s.branch });
      items.push({ col: "removeBranch", branch: s.branch });
    }
    if (ctx.canBranch) items.push({ col: "createBranch" });
    return items;
  }
  if (ctx.joinNextStep) {
    items.push({ col: "next", branch: ctx.joinNextStep.branch, index: ctx.joinNextStep.index });
    items.push({ col: "removeJoinNext" });
  }
  for (const slug of ctx.candidateSlugs) items.push({ col: "candidate", slug });
  for (const s of ctx.branchStarts) {
    items.push({ col: "branch", branch: s.branch });
    items.push({ col: "removeBranch", branch: s.branch });
  }
  if (ctx.canBranch) items.push({ col: "createBranch" });
  if (!ctx.joinNextStep && !ctx.canBranch && ctx.candidateSlugs.length === 0 && ctx.branchStarts.length === 0 && ctx.canAddStep) {
    items.push({ col: "add" });
  }
  if (ctx.canMarkFinish) items.push({ col: "markFinish" });
  if (ctx.isFinishStep) items.push({ col: "finish" });
  return items;
}

function sameCursor(a: StoryCursor, b: StoryCursor): boolean {
  if (a.col !== b.col) return false;
  switch (a.col) {
    case "prev":
    case "joinPrev":
    case "removeJoinPrev":
    case "next":
      return b.col === a.col && a.branch === b.branch && a.index === b.index;
    case "branch":
    case "removeBranch":
      return b.col === a.col && a.branch === b.branch;
    case "candidate":
      return b.col === "candidate" && a.slug === b.slug;
    default:
      return true;
  }
}

export function resolveStoryCursor(cursor: StoryCursor | null, ctx: StoryCursorContext): StoryCursor | null {
  if (cursor) {
    switch (cursor.col) {
      case "start":
        if (ctx.prevStep === null) return cursor;
        break;
      case "prev":
        if (ctx.prevStep && ctx.prevStep.branch === cursor.branch && ctx.prevStep.index === cursor.index) return cursor;
        break;
      case "joinPrev":
      case "removeJoinPrev":
        if (ctx.joinedPrevSteps.some((s) => s.branch === cursor.branch && s.index === cursor.index)) return cursor;
        break;
      case "focus":
        if (ctx.hasFocus) return cursor;
        break;
      case "next":
        if (
          (ctx.nextStep && ctx.nextStep.branch === cursor.branch && ctx.nextStep.index === cursor.index) ||
          (ctx.joinNextStep && ctx.joinNextStep.branch === cursor.branch && ctx.joinNextStep.index === cursor.index)
        ) {
          return cursor;
        }
        break;
      case "removeJoinNext":
        if (ctx.joinNextStep && !ctx.nextStep) return cursor;
        break;
      case "branch":
      case "removeBranch":
        if (ctx.branchStarts.some((s) => s.branch === cursor.branch)) return cursor;
        break;
      case "candidate":
        if (ctx.nextStep === null && !ctx.joinNextStep && ctx.candidateSlugs.includes(cursor.slug)) return cursor;
        break;
      case "createBranch":
        if (ctx.canBranch) return cursor;
        break;
      case "add":
        if (ctx.nextStep === null && !ctx.joinNextStep && !ctx.canBranch && ctx.candidateSlugs.length === 0 && ctx.branchStarts.length === 0 && ctx.canAddStep) return cursor;
        break;
      case "join":
        if (ctx.canJoin) return cursor;
        break;
      case "finish":
        if (ctx.isFinishStep) return cursor;
        break;
      case "markFinish":
        if (ctx.canMarkFinish) return cursor;
        break;
    }
  }
  if (ctx.selectionType === "start" && ctx.prevStep === null) return { col: "start" };
  if (ctx.selectionType === "finish" && ctx.isFinishStep) return { col: "finish" };
  if (ctx.hasFocus) return { col: "focus" };
  return null;
}

function sameStep(a: { branch: string; index: number }, b: { branch: string; index: number }): boolean {
  return a.branch === b.branch && a.index === b.index;
}

export function moveStoryCursor(
  cursor: StoryCursor | null,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
  ctx: StoryCursorContext,
): StoryCursor | null {
  const cur = resolveStoryCursor(cursor, ctx);
  if (!cur) return cur;

  if (key === "ArrowLeft") {
    if (
      cur.col === "next" ||
      cur.col === "removeJoinNext" ||
      cur.col === "candidate" ||
      cur.col === "add" ||
      cur.col === "branch" ||
      cur.col === "removeBranch" ||
      cur.col === "createBranch" ||
      cur.col === "finish" ||
      cur.col === "markFinish"
    ) {
      return ctx.hasFocus ? { col: "focus" } : cur;
    }
    if (cur.col === "focus") {
      const left = leftColumnItems(ctx);
      if (left.length > 0) return left[0]!;
    }
    return cur;
  }

  if (key === "ArrowRight") {
    if (cur.col === "start" || cur.col === "prev" || cur.col === "joinPrev" || cur.col === "removeJoinPrev" || cur.col === "join") {
      return ctx.hasFocus ? { col: "focus" } : cur;
    }
    if (cur.col === "focus") {
      const right = rightColumnItems(ctx);
      if (right.length > 0) return right[0]!;
    }
    return cur;
  }

  const left = leftColumnItems(ctx);
  const leftIdx = left.findIndex((item) => sameCursor(item, cur));
  if (leftIdx >= 0) {
    const nextIdx = key === "ArrowUp" ? Math.max(0, leftIdx - 1) : Math.min(left.length - 1, leftIdx + 1);
    return left[nextIdx]!;
  }

  const right = rightColumnItems(ctx);
  const rightIdx = right.findIndex((item) => sameCursor(item, cur));
  if (rightIdx >= 0) {
    const nextIdx = key === "ArrowUp" ? Math.max(0, rightIdx - 1) : Math.min(right.length - 1, rightIdx + 1);
    return right[nextIdx]!;
  }

  return cur;
}


// ── Main StoryGraph component ─────────────────────────────────────────────────

export function StoryGraph({ story, selection, followedBranch, onSelectStart, onSelectStep, onStoryChange, onEditStoryDescription, onEditStepArtifact, onAddCandidateStep, onSelectFinish, onUnfinish }: StoryGraphProps) {
  const { bySlug } = useData();
  const toast = useToast();
  const graphRef = useRef<HTMLDivElement>(null);
  const [removeTarget, setRemoveTarget] = useState<StoryStep | null>(null);
  const [removeBranchTarget, setRemoveBranchTarget] = useState<string | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [pickingStart, setPickingStart] = useState(false);
  const [pickingNext, setPickingNext] = useState(false);
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [branchName, setBranchName] = useState("");
  const [joiningPick, setJoiningPick] = useState(false);
  const [addingBusy, setAddingBusy] = useState(false);
  const [cursor, setCursor] = useState<StoryCursor | null>(null);
  // Step-description clipboard for Alt+C / Alt+V. Remembers the step it was
  // copied from so pasting onto that very step can be refused.
  const [stepClipboard, setStepClipboard] = useState<{ key: string; content: string } | null>(null);
  const [confirmPaste, setConfirmPaste] = useState(false);
  const [pendingPasteTarget, setPendingPasteTarget] = useState<StoryStep | null>(null);

  const focusRef = (selection.type === "step" || selection.type === "finish") ? selection : null;
  const focusStep = focusRef ? focusRef.index : null;
  const focusBranch = focusRef ? focusRef.branch : null;

  // Every parent render hands us a fresh `story` object (StoryView keeps its
  // detail in state and replaces it after any mutation). Derive the pieces we
  // feed into child props from content signatures so the identities survive
  // unchanged story objects — otherwise memoized rows would re-render anyway.
  const storyRef = useRef(story);
  storyRef.current = story;

  const stepKey = (s: StoryStep) => `${s.branch}\u0002${s.index}`;
  const stepSig = (s: StoryStep) =>
    `${s.index}\u0002${s.artifactSlug}\u0002${s.content}\u0002${s.forkedFrom ? `${s.forkedFrom.branch}:${s.forkedFrom.step}` : "-"}\u0002${s.branchStarts.join(",")}\u0002${s.joinsInto ? `${s.joinsInto.branch}:${s.joinsInto.step}` : "-"}\u0002${s.joinedBy.map((r) => `${r.branch}:${r.step}`).join(",")}\u0002${s.isFinish ? "1" : "0"}`;
  const steps = useStableList(story.steps, stepKey, stepSig);

  const branchSig = useMemo(
    () => story.branches.map((b) => `${b.path}\u0002${b.name}`).join("\u0001"),
    [story.branches],
  );
  const branches = useSignatureMemo(branchSig, () => story.branches);

  const storySig = useMemo(
    () => `${story.id}\u0002${story.name}\u0002${story.category}\u0002${story.content}`,
    [story.id, story.name, story.category, story.content],
  );

  // Identity-stable story detail: same object while id/name/category/content
  // are unchanged; steps and branches arrays replaced when their content changed.
  const stableStory = useSignatureMemo(
    `${storySig}\u0004${steps.map(stepSig).join("\u0001")}\u0004${branchSig}`,
    () => ({ ...storyRef.current, steps, branches }),
  );

  // All steps grouped per branch path, index-sorted.
  const stepsByBranch = useMemo(() => {
    const map = new Map<string, StoryStep[]>();
    for (const s of steps) {
      const list = map.get(s.branch) ?? [];
      list.push(s);
      map.set(s.branch, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.index - b.index);
    return map;
  }, [steps]);

  // The branch path whose steps the node row currently follows. When a step of
  // a branch is focused, that branch is followed; otherwise the followed branch
  // handed down by StoryView (defaults to the main path).
  const activeBranch = focusBranch ?? followedBranch;

  // Derive the three displayed positions from the followed branch's step list
  // plus the focused step (branch + index). For the first step of a branch,
  // its `forkedFrom` step on the parent branch is shown as `prevStep` so the
  // user can see where the branch forked from and navigate back to it.
  const { prevStep, currentStep, nextStep } = useMemo(() => {
    const branchSteps = stepsByBranch.get(activeBranch) ?? [];
    if (branchSteps.length === 0) return { prevStep: null, currentStep: null, nextStep: null };
    let current: StoryStep | null = null;
    if (focusStep !== null) current = branchSteps.find((s) => s.index === focusStep) ?? null;
    if (!current) current = branchSteps[0]!;
    const currentPos = branchSteps.indexOf(current);
    const prev =
      currentPos > 0
        ? branchSteps[currentPos - 1]!
        : current.forkedFrom
          ? steps.find(
              (s) =>
                s.branch === current!.forkedFrom!.branch &&
                s.index === current!.forkedFrom!.step,
            ) ?? null
          : null;
    const next = currentPos < branchSteps.length - 1 ? branchSteps[currentPos + 1]! : null;
    return { prevStep: prev, currentStep: current, nextStep: next };
  }, [steps, stepsByBranch, activeBranch, focusStep]);

  // First steps of the branches that fork at the focused step (branch chips).
  const branchStarts = useMemo(() => {
    if (!currentStep) return [];
    return steps.filter(
      (s) => s.forkedFrom !== null && s.forkedFrom.branch === currentStep.branch && s.forkedFrom.step === currentStep.index,
    );
  }, [steps, currentStep]);

  // Branch steps whose `joinsInto` points at the focused step. These render
  // below the regular prev step (or Start) as additional incoming sources.
  const joinedPrevSteps = useMemo(() => {
    if (!currentStep) return [];
    const seen = new Set<string>();
    const out: StoryStep[] = [];
    for (const ref of currentStep.joinedBy) {
      const key = `${ref.branch}\u0000${ref.step}`;
      if (seen.has(key)) continue;
      const s = steps.find((x) => x.branch === ref.branch && x.index === ref.step);
      if (s) {
        seen.add(key);
        out.push(s);
      }
    }
    return out;
  }, [steps, currentStep]);

  // Target step on another branch when the focused step joins back into it.
  const joinNextStep = useMemo(() => {
    if (!currentStep || !currentStep.joinsInto) return null;
    const ref = currentStep.joinsInto;
    return steps.find((x) => x.branch === ref.branch && x.index === ref.step) ?? null;
  }, [steps, currentStep]);

  // The focused artifact — needed to show candidates and branch options.
  const focusedArtifact = currentStep ? bySlug.get(currentStep.artifactSlug) ?? null : null;

  // Outgoing neighbors of the focused artifact. They act as continuation
  // candidates when the focused step has no next step yet, and they mark the
  // focused step as branchable (the focused artifact has multiple targets).
  const outgoingTargets = useMemo(() => {
    if (!focusedArtifact) return [];
    return focusedArtifact.relationships
      .filter((r) => r.direction === "outgoing" && r.exists)
      .map((r) => ({ slug: r.slug, label: r.label, artifact: bySlug.get(r.slug) }))
      .filter((c): c is { slug: string; label: string; artifact: ArtifactSummary } => c.artifact !== undefined);
  }, [focusedArtifact, bySlug]);

  const candidates = useMemo(
    () => (nextStep || joinNextStep ? [] : outgoingTargets),
    [nextStep, joinNextStep, outgoingTargets],
  );
  const canBranch = outgoingTargets.length > 1;

  // Join is offered on the focused step (shown below its sources): the last step
  // of another non-ancestor branch (not already joined) can join into this step.
  const joinableBranchSteps = useMemo(() => {
    if (!currentStep) return [];
    const isAncestor = (candidateBranch: string, branch: string): boolean => {
      if (candidateBranch === "") return branch !== "";
      return branch.startsWith(`${candidateBranch}/`);
    };
    const out: StoryStep[] = [];
    for (const [branchPath, branchSteps] of stepsByBranch) {
      if (branchPath === activeBranch || branchSteps.length === 0) continue;
      if (isAncestor(branchPath, activeBranch)) continue;
      const fork = branchSteps[0]?.forkedFrom;
      if (fork && fork.branch === activeBranch && fork.step >= currentStep.index) continue;
      const last = branchSteps[branchSteps.length - 1]!;
      if (last.joinsInto !== null) continue;
      if (currentStep.joinedBy.some((r) => r.branch === last.branch && r.step === last.index)) continue;
      out.push(last);
    }
    return out;
  }, [stepsByBranch, currentStep, activeBranch]);

  // Edge labels: the relationship label between two consecutive step artifacts, if any.
  const prevLabel = useMemo(
    () => (prevStep && currentStep ? edgeLabel(bySlug, prevStep.artifactSlug, currentStep.artifactSlug) : ""),
    [bySlug, prevStep, currentStep],
  );
  const nextLabel = useMemo(() => {
    const target = nextStep ?? joinNextStep;
    return currentStep && target ? edgeLabel(bySlug, currentStep.artifactSlug, target.artifactSlug) : "";
  }, [bySlug, currentStep, nextStep, joinNextStep]);
  const joinPrevSig = useMemo(
    () =>
      joinedPrevSteps
        .map((s) => `${s.branch}:${s.index}:${s.artifactSlug}:${currentStep ? edgeLabel(bySlug, s.artifactSlug, currentStep.artifactSlug) : ""}`)
        .join("|"),
    [bySlug, joinedPrevSteps, currentStep],
  );
  const branchNextSig = useMemo(
    () =>
      branchStarts
        .map((s) => `${s.branch}:${s.index}:${s.artifactSlug}:${currentStep ? edgeLabel(bySlug, currentStep.artifactSlug, s.artifactSlug) : ""}`)
        .join("|"),
    [bySlug, branchStarts, currentStep],
  );

  // On first load: if no steps, show picker immediately.
  useEffect(() => {
    if (steps.length === 0) setPickingStart(true);
  }, [story.id]); // only on story change, not on every step add

  const stepsRef = useRef(steps);
  stepsRef.current = steps;
  const branchStartsRef = useRef(branchStarts);
  branchStartsRef.current = branchStarts;
  const joinedPrevStepsRef = useRef(joinedPrevSteps);
  joinedPrevStepsRef.current = joinedPrevSteps;
  const joinNextStepRef = useRef(joinNextStep);
  joinNextStepRef.current = joinNextStep;
  const joinableBranchStepsRef = useRef(joinableBranchSteps);
  joinableBranchStepsRef.current = joinableBranchSteps;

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
  const onSelectFinishRef = useRef(onSelectFinish);
  onSelectFinishRef.current = onSelectFinish;
  const onUnfinishRef = useRef(onUnfinish);
  onUnfinishRef.current = onUnfinish;
  const activeBranchRef = useRef(activeBranch);
  activeBranchRef.current = activeBranch;
  const selectionTypeRef = useRef(selection.type);
  selectionTypeRef.current = selection.type;
  const stepClipboardRef = useRef(stepClipboard);
  stepClipboardRef.current = stepClipboard;

  // Ref into the focused step's inline description editor (Enter / Ctrl+D target).
  const focusDescRef = useRef<MarkdownDescriptionHandle>(null);
  const addStepBtnRef = useRef<HTMLButtonElement>(null);

  const cursorCtx = useMemo<StoryCursorContext>(
    () => ({
      selectionType: selection.type,
      prevStep,
      joinedPrevSteps,
      hasFocus: currentStep !== null,
      nextStep,
      joinNextStep,
      branchStarts,
      candidateSlugs: nextStep || joinNextStep ? [] : candidates.map((c) => c.slug),
      canBranch: canBranch && !addingBusy,
      canAddStep: nextStep === null && joinNextStep === null && candidates.length === 0 && !addingBusy && !(currentStep?.isFinish ?? false),
      canJoin: joinableBranchSteps.length > 0 && !addingBusy,
      isFinishStep: (currentStep?.isFinish ?? false) && nextStep === null && joinNextStep === null,
      canMarkFinish: !(currentStep?.isFinish ?? true) && currentStep !== null && !addingBusy,
    }),
    [selection.type, prevStep, joinedPrevSteps, currentStep, nextStep, joinNextStep, branchStarts, candidates, canBranch, addingBusy, joinableBranchSteps],
  );
  const effectiveCursor = useMemo(() => resolveStoryCursor(cursor, cursorCtx), [cursor, cursorCtx]);

  const cursorCtxRef = useRef(cursorCtx);
  cursorCtxRef.current = cursorCtx;
  const effectiveCursorRef = useRef(effectiveCursor);
  effectiveCursorRef.current = effectiveCursor;
  const currentStepRef = useRef(currentStep);
  currentStepRef.current = currentStep;
  const modalOpenRef = useRef(false);
  modalOpenRef.current = pickingStart || pickingNext || creatingBranch || joiningPick || removeTarget !== null || removeBranchTarget !== null || confirmPaste;

  // Reset keyboard cursor when switching stories or changing selection.
  useEffect(() => {
    setCursor(null);
  }, [story.id, selection.type, focusBranch, focusStep]);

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
      onSelectStepRef.current(step.branch, step.index);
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
      const step = await api.addStep({
        storyId: storyRef.current.id,
        artifactSlug: slug,
        branch: activeBranchRef.current,
      });
      onStoryChangeRef.current({ ...storyRef.current, steps: [...stepsRef.current, step] });
      onSelectStepRef.current(step.branch, step.index);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAddingBusy(false);
    }
  }, [toast]);

  const handleAddNextStepRef = useRef(handleAddNextStep);
  handleAddNextStepRef.current = handleAddNextStep;

  // Mark the focused step as the finish of its branch.
  const handleMarkFinish = useCallback(async () => {
    const step = currentStepRef.current;
    if (!step) return;
    setAddingBusy(true);
    try {
      const updated = await api.setStoryFinish({ storyId: storyRef.current.id, step: step.index, branch: step.branch, isFinish: true });
      const updatedSteps = stepsRef.current.map((s) => (s.branch === step.branch && s.index === step.index ? { ...s, isFinish: updated.isFinish } : s));
      onStoryChangeRef.current({ ...storyRef.current, steps: updatedSteps });
      onSelectFinishRef.current?.(step.branch, step.index);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAddingBusy(false);
    }
  }, [toast]);

  const handleMarkFinishRef = useRef(handleMarkFinish);
  handleMarkFinishRef.current = handleMarkFinish;

  // Clear the finish flag on the focused step, reopening the story branch.
  const handleUnfinish = useCallback(async () => {
    const step = currentStepRef.current;
    if (!step) return;
    setAddingBusy(true);
    try {
      const updated = await api.setStoryFinish({ storyId: storyRef.current.id, step: step.index, branch: step.branch, isFinish: false });
      const updatedSteps = stepsRef.current.map((s) => (s.branch === step.branch && s.index === step.index ? { ...s, isFinish: updated.isFinish } : s));
      onStoryChangeRef.current({ ...storyRef.current, steps: updatedSteps });
      onUnfinishRef.current?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAddingBusy(false);
    }
  }, [toast]);

  const handleUnfinishRef = useRef(handleUnfinish);
  handleUnfinishRef.current = handleUnfinish;

  // Create a branch forking at the focused step with the given target slug.
  const handleCreateBranch = useCallback(async (slug: string, name: string) => {
    setCreatingBranch(false);
    setAddingBusy(true);
    try {
      const step = currentStepRef.current;
      if (!step) return;
      const r = await api.addBranch({
        storyId: storyRef.current.id,
        name,
        artifactSlug: slug,
        fromBranch: step.branch,
        fromStep: step.index,
      });
      const cur = storyRef.current;
      const branches = [...cur.branches, r.branch];
      const steps = [
        ...stepsRef.current.map((s) =>
          s === step ? { ...s, branchStarts: [...s.branchStarts, r.branch.path] } : s,
        ),
        r.step,
      ];
      onStoryChangeRef.current({ ...cur, steps, branches });
      onSelectStepRef.current(r.step.branch, r.step.index);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBranchName("");
      setAddingBusy(false);
    }
  }, [toast]);

  // Join a source step of another branch into the focused step ("branch\u0000index").
  const handleJoinBranch = useCallback(async (sourceKey: string) => {
    setJoiningPick(false);
    setAddingBusy(true);
    try {
      const step = currentStepRef.current;
      if (!step) return;
      const [fromBranch, fromStepStr] = sourceKey.split("\u0000");
      const source = joinableBranchStepsRef.current.find(
        (s) => s.branch === fromBranch && String(s.index) === fromStepStr,
      );
      if (!source) return;
      await api.joinBranch({
        storyId: storyRef.current.id,
        branch: step.branch,
        step: step.index,
        fromBranch: source.branch,
        fromStep: source.index,
      });
      const cur = storyRef.current;
      const steps = stepsRef.current.map((s) => {
        if (sameStep(s, source)) return { ...s, joinsInto: { branch: step.branch, step: step.index } };
        if (sameStep(s, step)) return { ...s, joinedBy: [...s.joinedBy, { branch: source.branch, step: source.index }] };
        return s;
      });
      onStoryChangeRef.current({ ...cur, steps, branches: cur.branches });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAddingBusy(false);
    }
  }, [toast]);

  // Remove a join edge between `source` (branch step) and `target` (joined-into step).
  const handleRemoveJoin = useCallback(async (source: StoryStep, target: StoryStep) => {
    setAddingBusy(true);
    try {
      await api.removeJoin({
        storyId: storyRef.current.id,
        branch: target.branch,
        step: target.index,
        fromBranch: source.branch,
        fromStep: source.index,
      });
      const cur = storyRef.current;
      const steps = stepsRef.current.map((s) => {
        if (sameStep(s, source)) return { ...s, joinsInto: null };
        if (sameStep(s, target)) {
          return {
            ...s,
            joinedBy: s.joinedBy.filter((r) => !(r.branch === source.branch && r.step === source.index)),
          };
        }
        return s;
      });
      onStoryChangeRef.current({ ...cur, steps, branches: cur.branches });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAddingBusy(false);
    }
  }, [toast]);

  const handleRemoveJoinRef = useRef(handleRemoveJoin);
  handleRemoveJoinRef.current = handleRemoveJoin;

  // Remove a branch entirely (its steps and sub-branches go with it).
  const handleRemoveBranch = useCallback(async (branch: string) => {
    setRemoveBusy(true);
    setAddingBusy(true);
    try {
      const r = await api.removeBranch({ storyId: storyRef.current.id, branch });
      const removed = new Set(r.removedBranches);
      const cur = storyRef.current;
      const steps = stepsRef.current
        .filter((s) => !removed.has(s.branch))
        .map((s) => ({
          ...s,
          branchStarts: s.branchStarts.filter((b) => !removed.has(b)),
          joinsInto: s.joinsInto !== null && removed.has(s.joinsInto.branch) ? null : s.joinsInto,
          joinedBy: s.joinedBy.filter((ref) => !removed.has(ref.branch)),
        }));
      const branches = cur.branches.filter((b) => !removed.has(b.path));
      onStoryChangeRef.current({ ...cur, steps, branches });
      if (currentStepRef.current && removed.has(currentStepRef.current.branch)) {
        onSelectStartRef.current();
      }
      setRemoveBranchTarget(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemoveBusy(false);
      setAddingBusy(false);
    }
  }, [toast]);

  // ── Keyboard navigation ───────────────────────────────────────────────────
  // Mirrors the artifact graph shortcuts:
  //   - Arrow keys move the cursor across start/prev, focus, and next/branch/candidates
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
        const cur = effectiveCursorRef.current;
        const next = moveStoryCursor(
          cur,
          e.key as "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
          cursorCtxRef.current,
        );

        // If we pressed left/right and the cursor didn't move because we're already at the edge,
        // trigger navigation (same as Enter).
        if (cur && next && sameCursor(cur, next)) {
          if (e.key === "ArrowLeft") {
            if (cur.col === "prev" || cur.col === "joinPrev") {
              onSelectStepRef.current(cur.branch, cur.index);
              return;
            }
            if (cur.col === "start" && selectionTypeRef.current !== "start") {
              onSelectStartRef.current();
              return;
            }
          } else if (e.key === "ArrowRight") {
            if (cur.col === "next") {
              onSelectStepRef.current(cur.branch, cur.index);
              return;
            }
            if (cur.col === "branch") {
              onSelectStepRef.current(cur.branch, branchFirstIndex(cur.branch));
              return;
            }
            if (cur.col === "finish" && selectionTypeRef.current !== "finish") {
              onSelectFinishRef.current?.(currentStepRef.current!.branch, currentStepRef.current!.index);
              return;
            }
          }
        }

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
          !active.matches("[data-node], .story-candidate-node, .story-branch-btn, .story-branch-target-remove, .story-join-btn, .story-join-remove, .story-join-source-remove")
        ) {
          return;
        }
        e.preventDefault();
        switch (cur.col) {
          case "start":
            if (selectionTypeRef.current !== "start") onSelectStartRef.current();
            break;
          case "prev":
          case "joinPrev":
            onSelectStepRef.current(cur.branch, cur.index);
            break;
          case "removeJoinPrev": {
            const source = joinedPrevStepsRef.current.find((s) => s.branch === cur.branch && s.index === cur.index);
            const target = currentStepRef.current;
            if (source && target) void handleRemoveJoinRef.current(source, target);
            break;
          }
          case "next":
            onSelectStepRef.current(cur.branch, cur.index);
            break;
          case "removeJoinNext": {
            const source = currentStepRef.current;
            const target = joinNextStepRef.current;
            if (source && target) void handleRemoveJoinRef.current(source, target);
            break;
          }
          case "focus":
            if (selectionTypeRef.current === "start") {
              const step = currentStepRef.current;
              if (step) onSelectStepRef.current(step.branch, step.index);
            } else {
              focusDescRef.current?.startEditing();
            }
            break;
          case "branch":
            onSelectStepRef.current(cur.branch, branchFirstIndex(cur.branch));
            break;
          case "removeBranch":
            setRemoveBranchTarget(cur.branch);
            break;
          case "candidate":
            if (onAddCandidateStepRef.current) onAddCandidateStepRef.current(cur.slug);
            else void handleAddNextStepRef.current(cur.slug);
            break;
          case "createBranch":
            setBranchName("");
            setCreatingBranch(true);
            break;
          case "add":
            setPickingNext(true);
            break;
          case "join":
            setJoiningPick(true);
            break;
          case "finish":
            onSelectFinishRef.current?.(currentStepRef.current!.branch, currentStepRef.current!.index);
            break;
          case "markFinish":
            void handleMarkFinishRef.current();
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
          case "joinPrev":
          case "next":
            onSelectStepRef.current(cur.branch, cur.index);
            break;
          case "focus":
            if (selectionTypeRef.current === "step") {
              onEditStepArtifactRef.current?.();
            } else {
              const step = currentStepRef.current;
              if (step) onSelectStepRef.current(step.branch, step.index);
            }
            break;
          case "candidate":
            if (onAddCandidateStepRef.current) onAddCandidateStepRef.current(cur.slug);
            else void handleAddNextStepRef.current(cur.slug);
            break;
        }
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "c") {
        // Alt+C — copy the focused step's description into the story clipboard.
        e.preventDefault();
        const step = currentStepRef.current;
        if (!step) {
          toast.error("No focused step to copy the description from.");
          return;
        }
        if (step.content.trim() === "") {
          toast.error("The focused step has no description to copy.");
          return;
        }
        setStepClipboard({ key: `${storyRef.current.id}\u0000${step.branch}\u0000${step.index}`, content: step.content });
        void navigator.clipboard.writeText(step.content).catch(() => {
          /* ignore clipboard errors */
        });
        toast.success("Step description copied. Select another step and press Alt+V to paste it.");
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "v") {
        // Alt+V — replace the selected step's description with the copied one.
        e.preventDefault();
        const clip = stepClipboardRef.current;
        if (!clip) {
          toast.error("No step description copied yet. Press Alt+C on a step with a description first.");
          return;
        }
        const target =
          cur.col === "focus"
            ? currentStepRef.current
            : (cur.col === "prev" || cur.col === "joinPrev" || cur.col === "next")
              ? stepsRef.current.find((s) => s.branch === cur.branch && s.index === cur.index) ?? null
              : null;
        if (!target) {
          toast.error("Select a step node to paste the copied description onto.");
          return;
        }
        if (clip.key === `${storyRef.current.id}\u0000${target.branch}\u0000${target.index}`) {
          toast.error("This is the step the description was copied from.");
          return;
        }
        if (target.content.trim() !== "") {
          setPendingPasteTarget(target);
          setConfirmPaste(true);
          return;
        }
        void handlePasteStepRef.current(target);
        return;
      }

      if ((e.key === "Delete" || e.key === "Backspace") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (cur.col === "finish") {
          e.preventDefault();
          void handleUnfinishRef.current();
        } else if (cur.col === "focus" && currentStepRef.current) {
          e.preventDefault();
          setRemoveTarget(currentStepRef.current);
        } else if (cur.col === "prev" || cur.col === "next") {
          const target = stepsRef.current.find((s) => s.branch === cur.branch && s.index === cur.index);
          if (target) {
            e.preventDefault();
            setRemoveTarget(target);
          }
        }
      }
    };

    // First step index of a branch path, resolved from the current steps list.
    const branchFirstIndex = (branch: string): number => {
      const list = stepsRef.current.filter((s) => s.branch === branch);
      return list.length > 0 ? list[0]!.index : 1;
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleRemoveConfirm = useCallback(async () => {
    const target = removeTarget;
    if (!target) return;
    setRemoveBusy(true);
    try {
      const r = await api.removeStep({ storyId: storyRef.current.id, step: target.index, branch: target.branch });
      const removedBranches = new Set(r.removedBranches);
      const removedSteps = new Set(r.removedSteps);
      const cur = storyRef.current;
      // Drop the removed step range in the target branch, cascade-deleted branches,
      // and dangling refs the server scrubbed from the surviving step files.
      const steps = stepsRef.current
        .filter((s) => !removedBranches.has(s.branch) && !(s.branch === target.branch && s.index >= target.index))
        .map((s) => ({
          ...s,
          branchStarts: s.branchStarts.filter((b) => !removedBranches.has(b)),
          joinsInto: removedBranches.has(s.branch) || (s.joinsInto !== null && (removedBranches.has(s.joinsInto.branch) || (s.joinsInto.branch === target.branch && removedSteps.has(s.joinsInto.step)))) ? null : s.joinsInto,
          joinedBy: s.joinedBy.filter(
            (ref) => !removedBranches.has(ref.branch) && !(ref.branch === target.branch && removedSteps.has(ref.step)),
          ),
        }));
      const branches = cur.branches.filter((b) => !removedBranches.has(b.path));
      onStoryChangeRef.current({ ...cur, steps, branches });
      // Move selection to start if no steps remain, otherwise last remaining step of the branch.
      const branchSteps = steps.filter((s) => s.branch === target.branch);
      const last = branchSteps[branchSteps.length - 1];
      if (last) onSelectStepRef.current(last.branch, last.index);
      else onSelectStartRef.current();
      setRemoveTarget(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemoveBusy(false);
    }
  }, [removeTarget, toast]);

  const handleStepSaved = useCallback((branch: string, stepIndex: number, content: string) => {
    const updatedSteps = stepsRef.current.map((s) => (s.branch === branch && s.index === stepIndex ? { ...s, content } : s));
    onStoryChangeRef.current({ ...storyRef.current, steps: updatedSteps });
  }, []);

  // ── Alt+C / Alt+V step-description clipboard ──────────────────────────────
  // Alt+C stores the focused step's description; Alt+V replaces the selected
  // step's description with it. The paste target is whichever step node the
  // keyboard cursor points at (focused, prev/joined source, or next step).
  // A non-empty target description asks for confirmation first.

  const pasteBusyRef = useRef(false);

  const handlePasteStep = useCallback(async (target: StoryStep) => {
    const clip = stepClipboardRef.current;
    if (!clip || pasteBusyRef.current) return;
    pasteBusyRef.current = true;
    try {
      await api.updateStep({ storyId: storyRef.current.id, step: target.index, branch: target.branch, content: clip.content });
      const updatedSteps = stepsRef.current.map((s) => (sameStep(s, target) ? { ...s, content: clip.content } : s));
      onStoryChangeRef.current({ ...storyRef.current, steps: updatedSteps });
      toast.success(`Replaced the description of step ${target.index}${target.branch ? ` of ${target.branch}` : ""}.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      pasteBusyRef.current = false;
    }
  }, [toast]);

  const handlePasteStepRef = useRef(handlePasteStep);
  handlePasteStepRef.current = handlePasteStep;

  const closePasteConfirm = useCallback(() => {
    setConfirmPaste(false);
    setPendingPasteTarget(null);
  }, []);

  const confirmPasteReplace = useCallback(() => {
    setConfirmPaste(false);
    setPendingPasteTarget((target) => {
      if (target) void handlePasteStepRef.current(target);
      return null;
    });
  }, []);

  // Per-position remove/select callbacks, allocated once per rendered position
  // (not per render) so the memoized header/node rows keep their props stable.
  const removePrev = useMemo(() => (prevStep ? () => setRemoveTarget(prevStep) : null), [prevStep]);
  const removeCurrent = useMemo(() => (currentStep ? () => setRemoveTarget(currentStep) : null), [currentStep]);
  const removeNext = useMemo(() => (nextStep ? () => setRemoveTarget(nextStep) : null), [nextStep]);
  const selectPrev = useMemo(() => (prevStep ? () => onSelectStepRef.current(prevStep.branch, prevStep.index) : undefined), [prevStep]);
  // While the start node is selected, focusStep is null and the graph centers
  // the branch's first step. Clicking that node must select the step it shows.
  const selectCurrent = useMemo(
    () => (focusStep === null && currentStep ? () => onSelectStepRef.current(currentStep.branch, currentStep.index) : undefined),
    [focusStep, currentStep],
  );
  const selectNext = useMemo(() => (nextStep ? () => onSelectStepRef.current(nextStep.branch, nextStep.index) : undefined), [nextStep]);
  const savedPrev = useMemo(() => (prevStep ? (c: string) => handleStepSaved(prevStep.branch, prevStep.index, c) : undefined), [prevStep, handleStepSaved]);
  const savedCurrent = useMemo(() => (currentStep ? (c: string) => handleStepSaved(currentStep.branch, currentStep.index, c) : undefined), [currentStep, handleStepSaved]);
  const savedNext = useMemo(() => (nextStep ? (c: string) => handleStepSaved(nextStep.branch, nextStep.index, c) : undefined), [nextStep, handleStepSaved]);
  const pickCandidate = useCallback((slug: string) => void handleAddNextStep(slug), [handleAddNextStep]);
  const closeStartPicker = useCallback(() => setPickingStart(false), []);
  const closeNextPicker = useCallback(() => setPickingNext(false), []);
  const openNextPicker = useCallback(() => setPickingNext(true), []);
  const openStartPicker = useCallback(() => setPickingStart(true), []);
  const openBranchDialog = useCallback(() => {
    setBranchName("");
    setCreatingBranch(true);
  }, []);
  const closeBranchDialog = useCallback(() => setCreatingBranch(false), []);
  const closeJoinPick = useCallback(() => setJoiningPick(false), []);
  const removeBranchCb = useCallback(
    (branch: string) => void handleRemoveBranch(branch),
    [handleRemoveBranch],
  );
  const closeConfirm = useCallback(() => setRemoveTarget(null), []);
  const confirmRemove = useCallback(() => void handleRemoveConfirm(), [handleRemoveConfirm]);

  const branchLabelFor = useCallback(
    (branchPath: string) => {
      if (branchPath === "") return "Main";
      return branches.find((b) => b.path === branchPath)?.name || branchPath.split("/").pop() || branchPath;
    },
    [branches],
  );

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
  const joinNextArtifact = joinNextStep ? bySlug.get(joinNextStep.artifactSlug) ?? null : null;
  // Steps that the remove confirm dialog will delete: the target range in its
  // branch plus every step of branches forking off those steps (cascade).
  const removedCount =
    removeTarget !== null
      ? steps.filter(
          (s) =>
            (s.branch === removeTarget.branch && s.index >= removeTarget.index) ||
            (s.forkedFrom !== null &&
              s.forkedFrom.branch === removeTarget.branch &&
              s.forkedFrom.step >= removeTarget.index),
        ).length
      : 0;

  const renderBranchTargets = () =>
    branchStarts.map((s) => {
      const bArtifact = bySlug.get(s.artifactSlug) ?? null;
      const label = currentStep ? edgeLabel(bySlug, currentStep.artifactSlug, s.artifactSlug) : "";
      return (
        <div key={s.branch} className="story-branch-target">
          <div className="story-branch-target-meta">
            <GitBranch size={12} aria-hidden />
            <span>{branchLabelFor(s.branch)} · Step {s.index}</span>
            <button
              type="button"
              className="btn ghost icon story-branch-target-remove"
              data-graph-cursor={effectiveCursor?.col === "removeBranch" && effectiveCursor.branch === s.branch ? "true" : undefined}
              onClick={() => setRemoveBranchTarget(s.branch)}
              disabled={addingBusy}
              title="Remove this branch"
            >
              <X size={12} aria-hidden />
            </button>
          </div>
          <StepNode
            artifact={bArtifact}
            fallbackSlug={s.artifactSlug}
            role="next"
            dataNode="branch-next"
            edgeLabel={label}
            onFocus={() => onSelectStepRef.current(s.branch, s.index)}
            cursor={effectiveCursor?.col === "branch" && effectiveCursor.branch === s.branch}
          />
        </div>
      );
    });

  // The left column shows the Start node when focused on the branch's first
  // step (no prev step). Joined source steps stack below it.
  const showStart = !prevStep;

  return (
    <>
      <div className="story-graph" ref={graphRef} tabIndex={-1} aria-label="Story graph">
        {/* Header row: step badges / candidates heading */}
        <div className="story-row story-head-row">
          <div className="story-cell in">
            {prevStep && (
              <StepHeader
                step={prevStep}
                branchLabel={currentStep && prevStep.branch !== currentStep.branch ? branchLabelFor(prevStep.branch) : undefined}
                onRemove={removePrev ?? undefined}
              />
            )}
          </div>
          <div className="story-cell focus">
            {currentStep && (
              <StepHeader
                step={currentStep}
                branchLabel={currentStep.branch !== "" ? branchLabelFor(currentStep.branch) : undefined}
                onRemove={removeCurrent ?? undefined}
              />
            )}
          </div>
          <div className="story-cell out">
            {nextStep ? (
              <StepHeader step={nextStep} onRemove={removeNext ?? undefined} />
            ) : joinNextStep ? (
              <StepHeader
                step={joinNextStep}
                branchLabel={branchLabelFor(joinNextStep.branch)}
              />
            ) : candidates.length > 0 || canBranch ? (
              <div className="story-candidates-header">
                <span className="story-candidates-label">
                  {candidates.length > 0 ? "Choose next step" : "Next step"}
                </span>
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

        {/* Node row: start / prev steps + joined sources + Join branch → focused step → next step / join target, branch chips or candidates */}
        <div className="story-row story-node-row">
          <div className="story-cell in">
            <div className="story-in-stack">
              {prevStep ? (
                <StepNode
                  artifact={prevArtifact}
                  fallbackSlug={prevStep.artifactSlug}
                  role="prev"
                  onFocus={selectPrev}
                  cursor={effectiveCursor?.col === "prev" && effectiveCursor.branch === prevStep.branch && effectiveCursor.index === prevStep.index}
                />
              ) : (
                <StartNode
                  selected={selection.type === "start"}
                  onSelect={onSelectStart}
                  cursor={effectiveCursor?.col === "start"}
                />
              )}
              {joinedPrevSteps.map((jp) => {
                const jpArtifact = bySlug.get(jp.artifactSlug) ?? null;
                const label = currentStep ? edgeLabel(bySlug, jp.artifactSlug, currentStep.artifactSlug) : "";
                return (
                  <div key={`${jp.branch}\u0000${jp.index}`} className="story-join-source">
                    <div className="story-join-source-meta">
                      <span>{branchLabelFor(jp.branch)} · Step {jp.index}</span>
                      {currentStep && (
                        <button
                          type="button"
                          className="btn ghost icon story-join-source-remove"
                          data-graph-cursor={effectiveCursor?.col === "removeJoinPrev" && effectiveCursor.branch === jp.branch && effectiveCursor.index === jp.index ? "true" : undefined}
                          onClick={() => void handleRemoveJoin(jp, currentStep)}
                          disabled={addingBusy}
                          title="Remove this join"
                        >
                          <X size={12} aria-hidden />
                        </button>
                      )}
                    </div>
                    <StepNode
                      artifact={jpArtifact}
                      fallbackSlug={jp.artifactSlug}
                      role="prev"
                      dataNode="join-prev"
                      edgeLabel={label}
                      onFocus={() => onSelectStepRef.current(jp.branch, jp.index)}
                      cursor={effectiveCursor?.col === "joinPrev" && effectiveCursor.branch === jp.branch && effectiveCursor.index === jp.index}
                    />
                  </div>
                );
              })}
              {joinableBranchSteps.length > 0 && (
                <button
                  type="button"
                  className="btn ghost story-join-btn"
                  data-graph-cursor={effectiveCursor?.col === "join" ? "true" : undefined}
                  onClick={() => setJoiningPick(true)}
                  disabled={addingBusy}
                >
                  <GitMerge size={15} aria-hidden /> Join branch
                </button>
              )}
            </div>
          </div>
          <div className="story-cell focus">
            {currentStep ? (
              <StepNode
                artifact={focusedArtifact}
                fallbackSlug={currentStep.artifactSlug}
                role="focus"
                onFocus={selection.type === "start" ? selectCurrent : undefined}
                cursor={effectiveCursor?.col === "focus"}
              />
            ) : null}
          </div>
          <div className="story-cell out">
            {nextStep ? (
              <div className="story-next-stack">
                <StepNode
                  artifact={nextArtifact}
                  fallbackSlug={nextStep.artifactSlug}
                  role="next"
                  onFocus={selectNext}
                  cursor={effectiveCursor?.col === "next" && effectiveCursor.branch === nextStep.branch && effectiveCursor.index === nextStep.index}
                />
                {renderBranchTargets()}
                {canBranch && (
                  <button
                    type="button"
                    className="btn ghost story-branch-btn"
                    data-graph-cursor={effectiveCursor?.col === "createBranch" ? "true" : undefined}
                    onClick={openBranchDialog}
                    disabled={addingBusy}
                  >
                    <GitBranch size={15} aria-hidden /> Create branch
                  </button>
                )}
                {currentStep && !currentStep.isFinish && (
                  <button
                    type="button"
                    className="btn ghost story-finish-mark-btn"
                    data-graph-cursor={effectiveCursor?.col === "markFinish" ? "true" : undefined}
                    disabled={addingBusy}
                    onClick={() => void handleMarkFinish()}
                  >
                    <Flag size={16} aria-hidden /> Finish story
                  </button>
                )}
                {currentStep?.isFinish && (
                  <FinishNode
                    selected={selection.type === "finish"}
                    onSelect={() => onSelectFinish?.(currentStep.branch, currentStep.index)}
                    cursor={effectiveCursor?.col === "finish"}
                    onUnfinish={() => void handleUnfinish()}
                  />
                )}
              </div>
            ) : joinNextStep ? (
              <div className="story-next-stack">
                <StepNode
                  artifact={joinNextArtifact}
                  fallbackSlug={joinNextStep.artifactSlug}
                  role="next"
                  onFocus={() => onSelectStepRef.current(joinNextStep.branch, joinNextStep.index)}
                  cursor={effectiveCursor?.col === "next" && effectiveCursor.branch === joinNextStep.branch && effectiveCursor.index === joinNextStep.index}
                />
                {currentStep && (
                  <button
                    type="button"
                    className="btn ghost story-join-remove"
                    data-graph-cursor={effectiveCursor?.col === "removeJoinNext" ? "true" : undefined}
                    onClick={() => void handleRemoveJoin(currentStep, joinNextStep)}
                    disabled={addingBusy}
                    title="Remove this join"
                  >
                    <X size={14} aria-hidden /> Remove join
                  </button>
                )}
                {renderBranchTargets()}
                {canBranch && (
                  <button
                    type="button"
                    className="btn ghost story-branch-btn"
                    data-graph-cursor={effectiveCursor?.col === "createBranch" ? "true" : undefined}
                    onClick={openBranchDialog}
                    disabled={addingBusy}
                  >
                    <GitBranch size={15} aria-hidden /> Create branch
                  </button>
                )}
                {currentStep && !currentStep.isFinish && (
                  <button
                    type="button"
                    className="btn ghost story-finish-mark-btn"
                    data-graph-cursor={effectiveCursor?.col === "markFinish" ? "true" : undefined}
                    disabled={addingBusy}
                    onClick={() => void handleMarkFinish()}
                  >
                    <Flag size={16} aria-hidden /> Finish story
                  </button>
                )}
                {currentStep?.isFinish && (
                  <FinishNode
                    selected={selection.type === "finish"}
                    onSelect={() => onSelectFinish?.(currentStep.branch, currentStep.index)}
                    cursor={effectiveCursor?.col === "finish"}
                    onUnfinish={() => void handleUnfinish()}
                  />
                )}
              </div>
            ) : (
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
                {renderBranchTargets()}
                {canBranch && (
                  <button
                    type="button"
                    className="btn ghost story-branch-btn"
                    data-graph-cursor={effectiveCursor?.col === "createBranch" ? "true" : undefined}
                    onClick={openBranchDialog}
                    disabled={addingBusy}
                  >
                    <GitBranch size={15} aria-hidden /> Create branch
                  </button>
                )}
                {(candidates.length > 0 || branchStarts.length > 0) && currentStep && !currentStep.isFinish && (
                  <button
                    type="button"
                    className="btn ghost story-finish-mark-btn"
                    data-graph-cursor={effectiveCursor?.col === "markFinish" ? "true" : undefined}
                    disabled={addingBusy}
                    onClick={() => void handleMarkFinish()}
                  >
                    <Flag size={16} aria-hidden /> Finish story
                  </button>
                )}
                {(candidates.length > 0 || branchStarts.length > 0) && currentStep?.isFinish && (
                  <FinishNode
                    selected={selection.type === "finish"}
                    onSelect={() => onSelectFinish?.(currentStep.branch, currentStep.index)}
                    cursor={effectiveCursor?.col === "finish"}
                    onUnfinish={() => void handleUnfinish()}
                  />
                )}
                {!canBranch && candidates.length === 0 && branchStarts.length === 0 && (
                  <div className="story-no-candidates">
                    {!currentStep.isFinish && <span className="none">End of branch</span>}
                    {!currentStep?.isFinish && (
                      <>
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
                        <button
                          type="button"
                          className="btn ghost story-finish-mark-btn"
                          data-graph-cursor={effectiveCursor?.col === "markFinish" ? "true" : undefined}
                          disabled={addingBusy}
                          onClick={() => void handleMarkFinish()}
                        >
                          <Flag size={16} aria-hidden /> Finish story
                        </button>
                      </>
                    )}
                    {currentStep?.isFinish && (
                      <FinishNode
                        selected={selection.type === "finish"}
                        onSelect={() => onSelectFinish?.(currentStep.branch, currentStep.index)}
                        cursor={effectiveCursor?.col === "finish"}
                        onUnfinish={() => void handleUnfinish()}
                      />
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Description row: descriptions for prev, focus and next steps */}
        <div className="story-row story-desc-row">
          <div className="story-cell in">
            {prevStep ? (
              <StepDesc step={prevStep} storyId={stableStory.id} editable={false} onSaved={savedPrev ?? undefined} />
            ) : null}
          </div>
          <div className="story-cell focus">
            {currentStep ? (
              <StepDesc step={currentStep} storyId={stableStory.id} editable onSaved={savedCurrent!} descRef={focusDescRef} />
            ) : null}
          </div>
          <div className="story-cell out">
            {nextStep ? (
              <StepDesc step={nextStep} storyId={stableStory.id} editable={false} onSaved={savedNext ?? undefined} />
            ) : joinNextStep ? (
              <StepDesc step={joinNextStep} storyId={stableStory.id} editable={false} />
            ) : null}
          </div>
        </div>
        {graphRef.current && (
          <EdgeLayer
            graphEl={graphRef.current}
            showStart={showStart}
            prevSlug={prevStep?.artifactSlug ?? null}
            joinPrevSig={joinPrevSig}
            focusSlug={currentStep?.artifactSlug ?? ""}
            nextSlug={nextStep?.artifactSlug ?? joinNextStep?.artifactSlug ?? (candidates.length > 0 ? candidates[0]!.artifact.slug : null)}
            branchNextSig={branchNextSig}
            prevLabel={prevLabel}
            nextLabel={nextLabel}
            isFinish={cursorCtx.isFinishStep}
          />
        )}
      </div>

      {pickingNext && focusedArtifact && (
        <ArtifactPicker
          title="Pick the next artifact"
          candidatesOf={candidates.length > 0 ? focusedArtifact : undefined}
          onPick={(slug) => void handleAddNextStep(slug)}
          onClose={closeNextPicker}
        />
      )}

      {creatingBranch && (
        <BranchDialog
          storyId={story.id}
          targets={outgoingTargets}
          defaultTarget={
            outgoingTargets.find(
              (t) =>
                t.slug !== nextStep?.artifactSlug &&
                !branchStarts.some((s) => s.artifactSlug === t.slug),
            )?.slug ??
            outgoingTargets.find((t) => t.slug !== nextStep?.artifactSlug)?.slug ??
            outgoingTargets[0]?.slug ??
            ""
          }
          branchName={branchName}
          setBranchName={setBranchName}
          onConfirm={(slug, name) => void handleCreateBranch(slug, name)}
          onClose={closeBranchDialog}
        />
      )}

      {joiningPick && (
        <JoinPicker
          sources={joinableBranchSteps}
          branchLabelFor={branchLabelFor}
          storyId={story.id}
          onPick={(key) => void handleJoinBranch(key)}
          onClose={closeJoinPick}
        />
      )}

      {confirmPaste && (
        <ConfirmDialog
          title="Replace step description"
          confirmLabel="Replace"
          onConfirm={confirmPasteReplace}
          onClose={closePasteConfirm}
        >
          <p>
            Replace the description of step {pendingPasteTarget?.index ?? "?"} of branch{" "}
            &quot;{pendingPasteTarget?.branch || "main"}&quot; with the copied step description?
          </p>
        </ConfirmDialog>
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
            This will remove step {removeTarget.index} of branch &quot;{removeTarget.branch || "main"}&quot; and all
            following steps ({removedCount} step{removedCount === 1 ? "" : "s"} total). Branches forking off removed
            steps are removed as well. This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
      {removeBranchTarget !== null && (
        <ConfirmDialog
          title="Remove branch"
          confirmLabel="Remove"
          danger
          busy={removeBusy}
          onConfirm={() => removeBranchCb(removeBranchTarget)}
          onClose={() => setRemoveBranchTarget(null)}
        >
          <p>
            This will remove branch &quot;{branchLabelFor(removeBranchTarget)}&quot; along with all its steps and
            sub-branches. This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

// ── Styled target artifact picker (matches TypeSelect look & keyboard UX) ────

interface BranchTargetOption {
  slug: string;
  label: string;
  artifact: ArtifactSummary;
}

function ArtifactTargetSelect({
  id,
  targets,
  value,
  onChange,
}: {
  id?: string;
  targets: BranchTargetOption[];
  value: string;
  onChange: (slug: string) => void;
}) {
  const { typeFor } = useData();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const currentIndex = Math.max(0, targets.findIndex((t) => t.slug === value));
  const current = targets[currentIndex] ?? null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = () => {
    setActive(currentIndex);
    setOpen(true);
  };

  const pick = (index: number) => {
    const t = targets[index];
    if (t) onChange(t.slug);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const last = targets.length - 1;
    const move = (index: number) => {
      e.preventDefault();
      if (!open) show();
      setActive(Math.min(Math.max(index, 0), last));
    };
    switch (e.key) {
      case "ArrowDown":
        return open ? move(active + 1) : move(currentIndex);
      case "ArrowUp":
        return open ? move(active - 1) : move(currentIndex);
      case "Home":
        return move(0);
      case "End":
        return move(last);
      case "Enter":
      case " ":
        e.preventDefault();
        e.stopPropagation();
        return open ? pick(active) : show();
      case "Escape":
        if (open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
        }
        return;
      case "Tab":
        return setOpen(false);
    }
  };

  const currentType = current ? typeFor(current.artifact.type) : undefined;
  const currentColor = currentType?.color ?? "gray-400";

  return (
    <div className="type-select story-target-select" ref={wrap}>
      <button
        id={id}
        type="button"
        className="type-select-button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        {current ? (
          <>
            <TypeBadge color={currentColor} icon={currentType?.icon ?? "File"} size={26} />
            <span className="story-target-option-text">
              <span className="name">{current.artifact.name}</span>
              <span className="node-meta">
                <TypeChip color={currentColor} name={current.artifact.type} />
                {current.label && <span className="story-candidate-label">{current.label}</span>}
              </span>
            </span>
          </>
        ) : (
          <span className="name muted">Choose starting artifact</span>
        )}
        <ChevronDown size={18} aria-hidden className="chevron" />
      </button>
      {open && (
        <ul className="type-options story-target-options" role="listbox" id={listId} ref={list} aria-label="Starting artifact">
          {targets.map((t, i) => {
            const type = typeFor(t.artifact.type);
            const color = type?.color ?? "gray-400";
            const selected = t.slug === current?.slug;
            return (
              <li
                key={t.slug}
                id={`${listId}-${i}`}
                data-index={i}
                role="option"
                aria-selected={selected}
                className={i === active ? "active" : undefined}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
              >
                <TypeBadge color={color} icon={type?.icon ?? "File"} size={26} />
                <span className="story-target-option-text">
                  <span className="name">{t.artifact.name}</span>
                  <span className="node-meta">
                    <TypeChip color={color} name={t.artifact.type} />
                    {t.label && <span className="story-candidate-label">{t.label}</span>}
                  </span>
                </span>
                {selected && <Check size={16} aria-hidden className="check" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ── Branch creation dialog: name + target artifact of the focused step ────────

interface BranchDialogProps {
  storyId: string;
  targets: BranchTargetOption[];
  defaultTarget?: string;
  branchName: string;
  setBranchName: (name: string) => void;
  onConfirm: (slug: string, name: string) => void;
  onClose: () => void;
}

function BranchDialog({ targets, defaultTarget, branchName, setBranchName, onConfirm, onClose }: BranchDialogProps) {
  const [target, setTarget] = useState<string>(defaultTarget ?? targets[0]?.slug ?? "");
  const nameInputId = useId();
  const targetInputId = useId();
  const nameOk = branchName.trim().length > 0;
  const submit = () => {
    if (target && nameOk) onConfirm(target, branchName.trim());
  };
  return (
    <ConfirmDialog
      title="Create branch"
      confirmLabel="Create"
      blocked={!nameOk || !target}
      busy={false}
      onConfirm={submit}
      onClose={onClose}
    >
      <div className="story-branch-form">
        <div className="field">
          <label htmlFor={nameInputId}>Branch name</label>
          <input
            id={nameInputId}
            className="input"
            value={branchName}
            onChange={(e) => setBranchName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && nameOk && target) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="e.g. Gold checkout"
            autoFocus
          />
        </div>
        <div className="field">
          <label htmlFor={targetInputId}>Starting artifact</label>
          <ArtifactTargetSelect id={targetInputId} targets={targets} value={target} onChange={setTarget} />
        </div>
        <p className="muted">
          The branch forks at the focused step; its first step references the selected artifact.
        </p>
      </div>
    </ConfirmDialog>
  );
}

// ── Join picker: choose the branch step that joins into the focused step ─────

interface JoinPickerProps {
  storyId: string;
  sources: StoryStep[];
  branchLabelFor: (branchPath: string) => string;
  onPick: (sourceKey: string) => void;
  onClose: () => void;
}

function JoinPicker({ sources, branchLabelFor, onPick, onClose }: JoinPickerProps) {
  const { bySlug, typeFor } = useData();
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const activeIndex = sources.length === 0 ? -1 : Math.min(active, sources.length - 1);

  useEffect(() => {
    if (activeIndex < 0) return;
    listRef.current
      ?.querySelector<HTMLElement>(".story-picker-item.active")
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, sources]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        if (sources.length === 0) return;
        e.preventDefault();
        setActive((i) => Math.min(Math.min(i, sources.length - 1) + 1, sources.length - 1));
      } else if (e.key === "ArrowUp") {
        if (sources.length === 0) return;
        e.preventDefault();
        setActive((i) => Math.max(Math.min(i, sources.length - 1) - 1, 0));
      } else if (e.key === "Home") {
        if (sources.length === 0) return;
        e.preventDefault();
        setActive(0);
      } else if (e.key === "End") {
        if (sources.length === 0) return;
        e.preventDefault();
        setActive(sources.length - 1);
      } else if (e.key === "Enter") {
        if (activeIndex < 0) return;
        const s = sources[activeIndex];
        if (!s) return;
        e.preventDefault();
        onPick(`${s.branch}\u0000${s.index}`);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sources, activeIndex, onPick, onClose]);

  return (
    <div className="story-picker-overlay" role="dialog" aria-label="Join branch">
      <div className="story-picker">
        <div className="story-picker-header">
          <h3>Join branch into this step</h3>
          <button type="button" className="btn ghost icon" onClick={onClose} title="Cancel">
            <X size={18} />
          </button>
        </div>
        <div className="story-picker-list" role="listbox" ref={listRef}>
          {sources.length === 0 ? (
            <p className="story-picker-empty">No branch steps available to join.</p>
          ) : (
            sources.map((s, i) => {
              const artifact = bySlug.get(s.artifactSlug);
              const type = artifact ? typeFor(artifact.type) : undefined;
              const color = type?.color ?? "gray-400";
              const isActive = i === activeIndex;
              return (
                <button
                  key={`${s.branch}\u0000${s.index}`}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  className={`story-picker-item${isActive ? " active" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => onPick(`${s.branch}\u0000${s.index}`)}
                >
                  {artifact ? (
                    <TypeBadge color={color} icon={type?.icon ?? "File"} size={28} />
                  ) : (
                    <span className="story-missing-badge" aria-hidden>
                      <AlertTriangle size={14} />
                    </span>
                  )}
                  <span className="story-picker-item-text">
                    <span className="story-picker-item-name">{artifact?.name ?? s.artifactSlug}</span>
                    <span className="node-meta">
                      {artifact ? (
                        <TypeChip color={color} name={artifact.type} />
                      ) : (
                        <span className="story-missing-chip">Missing artifact</span>
                      )}
                      <span className="story-candidate-label">
                        {branchLabelFor(s.branch)} · Step {s.index}
                      </span>
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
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
