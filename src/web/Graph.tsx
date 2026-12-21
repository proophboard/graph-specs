import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ArtifactSummary } from "../shared/types";
import { buildGraph, type Neighbor } from "./graph-model";
import { useData } from "./data";
import { TagIcons, TypeBadge, TypeChip, colorVars, tokenOf } from "./icons";
import { resolveTagEffects } from "./tag-effects";

/** How long the navigation animation runs (must match --graph-nav-dur in styles.css). */
const NAV_DUR_MS = 2000;

interface EdgeShape {
  key: string;
  d: string;
  dangling: boolean;
  label: string;
  x: number;
  y: number;
  /** Palette tokens: the edge fades from the source type's color to the target type's color. */
  from: string;
  to: string;
  x1: number;
  x2: number;
  /** Extra CSS classes from tag effects on either endpoint. */
  edgeClasses: string;
}

interface BracketShape {
  key: string;
  /** SVG path for the bracket line. */
  d: string;
  /** Label position. */
  lx: number;
  ly: number;
  /** "in" column brackets extend left; "out" extend right. */
  side: "in" | "out";
  label: string;
}

/**
 * Focused artifact in the middle, incoming relationships on the left (arrows point to the focus), outgoing on the
 * right (arrows point away from it). Labels sit on the edges. Edges are measured from the rendered nodes.
 */
export function Graph({ focus, onFocus, onFocusRequest, onDeleteRequest, onEditRequest, filterSlugs }: {
  focus: ArtifactSummary;
  onFocus: (slug: string) => void;
  /** Called when the user wants to move focus to the sidebar editor (Ctrl+D). */
  onFocusRequest?: () => void;
  /** Called when the user wants to delete the focused artifact (Delete key). */
  onDeleteRequest?: (slug: string) => void;
  /** Called when the user wants to open the EditArtifactDialog (Ctrl+E). */
  onEditRequest?: (slug: string) => void;
  /** When set, only neighbors whose slug is in this set are shown (dangling links always shown). */
  filterSlugs?: ReadonlySet<string>;
}) {
  const { bySlug, typeFor, tagConfigFor } = useData();
  const rawModel = buildGraph(focus, bySlug, typeFor);
  // Apply the filter: keep dangling links and any neighbor whose artifact passes the filter.
  const model = filterSlugs
    ? {
        incoming: rawModel.incoming.filter((n) => !n.exists || filterSlugs.has(n.slug)),
        outgoing: rawModel.outgoing.filter((n) => !n.exists || filterSlugs.has(n.slug)),
      }
    : rawModel;
  // Keyboard cursor: col = "in" | "focus" | "out", row = index within the col.
  const [cursor, setCursor] = useState<{ col: "in" | "focus" | "out"; row: number } | null>(null);
  const graphRef = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  /** Direction of the most-recently-initiated navigation; read during render and by the arrival effect. */
  const navDirRef = useRef<"left" | "right" | null>(null);
  /** Whether a navigation departure animation is currently in flight. */
  const navPendingRef = useRef(false);
  /**
   * Read navDirRef.current synchronously during render so data-nav-arriving is
   * present on the very first paint — before any useEffect runs.
   * This is an intentional ref-read-during-render: the ref is set before onFocus
   * triggers the re-render, so its value is stable for this render pass.
   */
  // eslint-disable-next-line react-compiler/react-compiler
  const navArriving = navDirRef.current;
  const [navArrivingActive, setNavArrivingActive] = useState<"left" | "right" | null>(null);
  const [edges, setEdges] = useState<EdgeShape[]>([]);
  const [brackets, setBrackets] = useState<BracketShape[]>([]);
  const [showBrackets, setShowBrackets] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  /**
   * Play the departure animation for NAV_DUR_MS, then call onFocus.
   *
   * Hero nodes (the chosen neighbor + the current focus) are animated via
   * element.animate() so they can move across the layout independently of
   * their column. Everything else is handled by CSS on data-nav-dir.
   *
   * - Chosen neighbor: stays opaque, slides toward center, scales up to focus size.
   * - Current focus: stays opaque, shrinks to neighbor size, slides toward where
   *   the chosen neighbor was.
   * - Other nodes in the same column as the chosen neighbor: CSS fade-out
   *   (the :not([data-nav-keep]) rule in the stylesheet handles them).
   * - Opposite column: CSS slide-out.
   */
  const triggerNav = (dir: "left" | "right", slug: string) => {
    if (navPendingRef.current) { console.log("[nav] blocked — already animating"); return; }
    navPendingRef.current = true;
    navDirRef.current = dir;
    console.log(`[nav] triggerNav START dir=${dir} slug=${slug} t=${performance.now().toFixed(1)}`);

    const graphEl = root.current;
    if (!graphEl) {
      navPendingRef.current = false;
      onFocus(slug);
      return;
    }

    const side = dir === "left" ? "incoming" : "outgoing";
    const neighborEl = graphEl.querySelector<HTMLElement>(`[data-edge="${side}|${slug}"]`);
    const focusEl    = graphEl.querySelector<HTMLElement>("[data-node='focus']");

    console.log(`[nav] neighborEl found=${!!neighborEl} focusEl found=${!!focusEl}`);

    // ── FLIP: clone both hero nodes into document.body so React can't touch them ──
    // Clones are position:fixed at their current screen coordinates.
    let neighborClone: HTMLElement | null = null;
    let focusClone: HTMLElement | null = null;
    let neighborDx = 0;
    let neighborDy = 0;

    if (neighborEl && focusEl) {
      const neighborRect = neighborEl.getBoundingClientRect();
      const focusRect    = focusEl.getBoundingClientRect();

      neighborDx = (focusRect.left + focusRect.width  / 2) - (neighborRect.left + neighborRect.width  / 2);
      neighborDy = (focusRect.top  + focusRect.height / 2) - (neighborRect.top  + neighborRect.height / 2);

      const growScale   = focusRect.width  / neighborRect.width;
      const shrinkScale = neighborRect.width / focusRect.width;

      console.log(`[nav] neighborRect=${JSON.stringify({left: neighborRect.left.toFixed(0), top: neighborRect.top.toFixed(0), w: neighborRect.width.toFixed(0), h: neighborRect.height.toFixed(0)})}`);
      console.log(`[nav] focusRect   =${JSON.stringify({left: focusRect.left.toFixed(0),    top: focusRect.top.toFixed(0),    w: focusRect.width.toFixed(0),    h: focusRect.height.toFixed(0)})}`);
      console.log(`[nav] dx=${neighborDx.toFixed(1)} dy=${neighborDy.toFixed(1)} grow=${growScale.toFixed(2)} shrink=${shrinkScale.toFixed(2)}`);

      const cloneStyle = (el: HTMLElement, rect: DOMRect): Partial<CSSStyleDeclaration> => ({
        position:        "fixed",
        left:            `${rect.left}px`,
        top:             `${rect.top}px`,
        width:           `${rect.width}px`,
        height:          `${rect.height}px`,
        margin:          "0",
        zIndex:          "100",
        pointerEvents:   "none",
        // Strip any animation the original might have so the clone starts clean.
        animation:       "none",
        transition:      "none",
      });

      neighborClone = neighborEl.cloneNode(true) as HTMLElement;
      Object.assign(neighborClone.style, cloneStyle(neighborEl, neighborRect));
      neighborClone.setAttribute("data-debug", "neighbor-clone");
      document.body.appendChild(neighborClone);

      focusClone = focusEl.cloneNode(true) as HTMLElement;
      Object.assign(focusClone.style, cloneStyle(focusEl, focusRect));
      focusClone.setAttribute("data-debug", "focus-clone");
      document.body.appendChild(focusClone);

      console.log(`[nav] clones appended to body t=${performance.now().toFixed(1)}`);

      // Hide the originals so they don't show through.
      neighborEl.style.visibility = "hidden";
      focusEl.style.visibility    = "hidden";

      const easing = "cubic-bezier(0.4, 0, 0.2, 1)";
      const opts: KeyframeAnimationOptions = { duration: NAV_DUR_MS, easing, fill: "forwards" };

      const na = neighborClone.animate(
        [
          { transform: "translate(0, 0) scale(1)" },
          { transform: `translate(${neighborDx}px, ${neighborDy}px) scale(${growScale})` },
        ],
        opts,
      );
      console.log(`[nav] neighborClone animation started t=${performance.now().toFixed(1)}`);

      const fa = focusClone.animate(
        [
          { transform: "translate(0, 0) scale(1)" },
          { transform: `translate(${neighborDx}px, ${neighborDy}px) scale(${shrinkScale})` },
        ],
        opts,
      );

      // Wait for BOTH animations to finish, then wait one rAF so the browser
      // has painted the final clone frame before React swaps the DOM.
      Promise.allSettled([na.finished, fa.finished]).then(() => {
        console.log(`[nav] both clones finished, waiting rAF t=${performance.now().toFixed(1)}`);
        requestAnimationFrame(() => {
          console.log(`[nav] rAF — removing clones, calling onFocus t=${performance.now().toFixed(1)}`);
          // Remove clones but do NOT restore visibility on the originals yet.
          // The originals are still at their old layout positions — making them
          // visible now would show a one-frame jump-back before React re-renders.
          // React will replace these DOM nodes entirely on re-render (the focus
          // slug changes), so we never need to restore their visibility manually.
          neighborClone!.remove();
          focusClone!.remove();
          if (neighborEl) neighborEl.removeAttribute("data-nav-keep");
          navPendingRef.current = false;
          onFocus(slug);
          console.log(`[nav] onFocus(${slug}) called t=${performance.now().toFixed(1)}`);
        });
      });
    }

    // Activate CSS departure animations for all non-hero nodes.
    graphEl.removeAttribute("data-nav-arriving");
    graphEl.setAttribute("data-nav-dir", dir);
    if (neighborEl) neighborEl.setAttribute("data-nav-keep", "true");

    // Fallback: if no hero elements were found, navigate immediately.
    if (!neighborClone) {
      window.setTimeout(() => {
        navPendingRef.current = false;
        onFocus(slug);
      }, 0);
    }
  };

  // Flat ordered list: all incoming nodes, then the focus, then outgoing. Used for arrow nav.
  const navList = useMemo(() => [
    ...model.incoming.filter((n) => n.exists && n.artifact).map((n) => ({ col: "in" as const, slug: n.slug })),
    { col: "focus" as const, slug: focus.slug },
    ...model.outgoing.filter((n) => n.exists && n.artifact).map((n) => ({ col: "out" as const, slug: n.slug })),
  ], [model, focus.slug]);

  // Reset cursor when the focus artifact changes.
  useEffect(() => setCursor(null), [focus.slug]);

  // Reset selection when the focus artifact changes.
  useEffect(() => setSelectedSlug(null), [focus.slug]);

  // When the focused artifact changes after a navigation, clear navDirRef (the
  // render already read it) and keep navArrivingActive set for the animation duration.
  useEffect(() => {
    const el = root.current;
    const dir = navDirRef.current;
    console.log(`[nav] arrival effect fired slug=${focus.slug} dir=${dir} t=${performance.now().toFixed(1)}`);

    // Safety: clear any visibility:hidden left on nodes from the departure phase.
    if (el) el.querySelectorAll<HTMLElement>(".node").forEach((n) => { n.style.visibility = ""; });

    if (!dir) {
      setNavArrivingActive(null);
      return;
    }
    // The render already consumed navDirRef.current via navArriving. Clear it now
    // so subsequent renders (e.g. from other state changes) don't re-apply it.
    navDirRef.current = null;
    setNavArrivingActive(dir);
    console.log(`[nav] navArrivingActive=${dir} set t=${performance.now().toFixed(1)}`);
    const tid = window.setTimeout(() => {
      setNavArrivingActive(null);
      console.log(`[nav] navArrivingActive cleared t=${performance.now().toFixed(1)}`);
    }, NAV_DUR_MS + 40);
    return () => window.clearTimeout(tid);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus.slug]);

  useEffect(() => {
    const el = graphRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      // Don't steal keys when focus is inside the graph's own buttons or the sidebar,
      // or any input / textarea / select (e.g. the search box, rename fields).
      const active = document.activeElement;
      const tag = (active as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (active && active !== el && (active as HTMLElement).closest?.(".graph, .sidebar")) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        setCursor((prev) => {
          const list = navList;
          if (list.length === 0) return prev;
          if (!prev) {
            // Start at focus, but skip selecting it - immediately move to the first item in the appropriate direction
            const fi = list.findIndex((n) => n.col === "focus");
            if (e.key === "ArrowLeft") {
              const inIdx = list.findIndex((n) => n.col === "in");
              if (inIdx >= 0) {
                setSelectedSlug(list[inIdx].slug);
                return { col: "in", row: 0 };
              } else {
                setSelectedSlug(focus.slug);
                return { col: "focus", row: fi >= 0 ? fi : 0 };
              }
            } else if (e.key === "ArrowRight") {
              const outIdx = list.findIndex((n) => n.col === "out");
              if (outIdx >= 0) {
                setSelectedSlug(list[outIdx].slug);
                return { col: "out", row: 0 };
              } else {
                setSelectedSlug(focus.slug);
                return { col: "focus", row: fi >= 0 ? fi : 0 };
              }
            } else {
              // ArrowUp/ArrowDown: stay at focus for now
              setSelectedSlug(focus.slug);
              return { col: "focus", row: fi >= 0 ? fi : 0 };
            }
          }
          const curIdx = list.findIndex((n) => n.col === prev.col && n.slug === (prev.col === "focus" ? focus.slug : navList.find((x) => x.col === prev.col)?.slug ?? ""));
          const colOrder = ["in", "focus", "out"] as const;
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            const colIdx = colOrder.indexOf(prev.col);
            const nextCol = colOrder[e.key === "ArrowLeft" ? Math.max(0, colIdx - 1) : Math.min(2, colIdx + 1)]!;
            const firstInCol = list.findIndex((n) => n.col === nextCol);
            if (firstInCol >= 0) {
              setSelectedSlug(list[firstInCol].slug);
              return { col: nextCol, row: 0 };
            }
            return prev;
          }
          // ArrowUp/Down: move within flat list staying in same column if possible
          const colItems = list.filter((n) => n.col === prev.col);
          const colRow = colItems.findIndex((n) => n.slug === (prev.col === "focus" ? focus.slug : colItems[prev.row]?.slug));
          if (e.key === "ArrowUp") {
            const nextRow = Math.max(0, (colRow < 0 ? 0 : colRow) - 1);
            setSelectedSlug(colItems[nextRow]?.slug ?? (prev.col === "focus" ? focus.slug : ""));
            return { col: prev.col, row: nextRow };
          } else {
            const nextRow = Math.min(colItems.length - 1, (colRow < 0 ? 0 : colRow) + 1);
            setSelectedSlug(colItems[nextRow]?.slug ?? (prev.col === "focus" ? focus.slug : ""));
            return { col: prev.col, row: nextRow };
          }
        });
        el.focus();
      } else if (e.key === "Enter") {
        if (!cursor) return;
        const colItems = navList.filter((n) => n.col === cursor.col);
        const item = colItems[cursor.row];
        if (item && item.col !== "focus") {
          triggerNav(item.col === "in" ? "left" : "right", item.slug);
        } else if (item && item.col === "focus" && onFocusRequest) {
          onFocusRequest();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === "e") {
        e.preventDefault();
        const target = selectedSlug ?? focus.slug;
        if (onEditRequest) {
          onEditRequest(target);
        } else if (target === focus.slug && onFocusRequest) {
          // No edit dialog available, fall back to opening the sidebar.
          onFocusRequest();
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        onDeleteRequest?.(selectedSlug ?? focus.slug);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "d") {
        e.preventDefault();
        if (selectedSlug && selectedSlug !== focus.slug) {
          // Navigate to the selected neighbor so the sidebar opens for it.
          const selEntry = navList.find((n) => n.slug === selectedSlug);
          triggerNav(selEntry?.col === "in" ? "left" : "right", selectedSlug);
        } else if (onFocusRequest) {
          onFocusRequest();
        }
      } else if (e.altKey && e.key === "n" && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        // Alt+N opens new artifact dialog, handled in ArtifactsView.
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navList, cursor, focus.slug, onFocus, onFocusRequest, onEditRequest, onDeleteRequest]);

  // Stable string key that changes whenever the visible neighbor set changes (e.g. filter applied/cleared).
  const neighborKey =
    model.incoming.map((n) => n.slug).join(",") + "|" + model.outgoing.map((n) => n.slug).join(",");

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const centerEl = el.querySelector<HTMLElement>("[data-node='focus']");
      if (!centerEl) return;
      const center = Object.assign(centerEl.getBoundingClientRect(), { dataset: centerEl.dataset });
      const out: EdgeShape[] = [];
      el.querySelectorAll<HTMLElement>("[data-edge]").forEach((node) => {
        const [side, slug] = node.dataset.edge!.split("|") as ["incoming" | "outgoing", string];
        const r = node.getBoundingClientRect();
        const cy = center.top + center.height / 2 - box.top;
        const ny = r.top + r.height / 2 - box.top;
        // From the neighbor's edge facing the focus, to the focus' edge facing the neighbor (arrowhead there / there).
        const [x1, x2] =
          side === "incoming"
            ? [r.right - box.left, center.left - box.left - 2]
            : [center.right - box.left, r.left - box.left - 2];
        const [sx, sy, ex, ey] = side === "incoming" ? [x1, ny, x2, cy] : [x1, cy, x2, ny];
        const mid = (sx + ex) / 2;
        const focusColor = tokenOf(center.dataset.color ?? "");
        const neighborColor = node.dataset.dangling === "true" ? "gray-1" : tokenOf(node.dataset.color ?? "");
        const [from, to] = side === "incoming" ? [neighborColor, focusColor] : [focusColor, neighborColor];
        const labels = (node.dataset.labels ?? "").split("\u0000").filter(Boolean);
        out.push({
          key: `${side}|${slug}`,
          d: `M ${sx} ${sy} C ${mid} ${sy}, ${mid} ${ey}, ${ex} ${ey}`,
          dangling: node.dataset.dangling === "true",
          label: labels.join(", "),
          x: mid,
          y: (sy + ey) / 2,
          from,
          to,
          x1: sx,
          x2: ex,
          edgeClasses: [node.dataset.edgeClasses ?? "", center.dataset.edgeClasses ?? ""].filter(Boolean).join(" "),
        });
      });
      setEdges(out);

      // Suppress brackets when the graph is too narrow — they'd overflow into the nodes.
      const BRACKET_MIN_WIDTH = 1200;
      if (box.width < BRACKET_MIN_WIDTH) {
        setBrackets([]);
        setShowBrackets(false);
        return;
      }
      setShowBrackets(true);

      // Compute category brackets.
      // For each column, group the rendered nodes by category and draw a bracket spanning each group.
      const newBrackets: BracketShape[] = [];
      const LEAD = 14;  // diagonal lead-out distance (px)
      const ARM = 32;   // horizontal arm length beyond the column edge (px)
      const PAD = 6;    // vertical padding inside the bracket above/below the first/last node

      for (const side of ["in", "out"] as const) {
        const colEl = el.querySelector<HTMLElement>(`.col.${side}`);
        if (!colEl) continue;

        // Collect nodes with their category, in DOM order (which matches the sorted model order).
        const nodeEls = Array.from(colEl.querySelectorAll<HTMLElement>("[data-edge]"));
        if (nodeEls.length === 0) continue;

        // Group consecutive nodes by category.
        type Group = { category: string; nodes: HTMLElement[] };
        const groups: Group[] = [];
        for (const nodeEl of nodeEls) {
          const cat = nodeEl.dataset.category ?? "";
          if (cat === "") continue; // skip uncategorised
          const last = groups[groups.length - 1];
          if (last && last.category === cat) {
            last.nodes.push(nodeEl);
          } else {
            groups.push({ category: cat, nodes: [nodeEl] });
          }
        }

        // Only draw brackets when there are categorised nodes.
        if (groups.length === 0) continue;

        for (const group of groups) {
          const rects = group.nodes.map((n) => n.getBoundingClientRect());
          const yTop = Math.min(...rects.map((r) => r.top)) - box.top - PAD;
          const yBot = Math.max(...rects.map((r) => r.bottom)) - box.top + PAD;
          const yMid = (yTop + yBot) / 2;

          if (side === "in") {
            // Bracket on the left: anchor at the left edge of nodes, arm extends further left.
            const xAnchor = Math.min(...rects.map((r) => r.left)) - box.left;
            const xOuter = xAnchor - ARM;
            // Path: top-right corner → diagonal to top-left → straight down → diagonal to bottom-right → bottom-right corner
            // Simplified as a square bracket: M top-anchor, diagonal to outer-top, vertical to outer-bottom, diagonal to bottom-anchor
            const d = [
              `M ${xAnchor} ${yTop}`,
              `L ${xOuter + LEAD} ${yTop}`,
              `L ${xOuter} ${yTop + LEAD}`,
              `L ${xOuter} ${yBot - LEAD}`,
              `L ${xOuter + LEAD} ${yBot}`,
              `L ${xAnchor} ${yBot}`,
            ].join(" ");
            newBrackets.push({ key: `in|${group.category}`, d, lx: xOuter - 4, ly: yMid, side: "in", label: group.category });
          } else {
            // Bracket on the right: anchor at the right edge of nodes, arm extends further right.
            const xAnchor = Math.max(...rects.map((r) => r.right)) - box.left;
            const xOuter = xAnchor + ARM;
            const d = [
              `M ${xAnchor} ${yTop}`,
              `L ${xOuter - LEAD} ${yTop}`,
              `L ${xOuter} ${yTop + LEAD}`,
              `L ${xOuter} ${yBot - LEAD}`,
              `L ${xOuter - LEAD} ${yBot}`,
              `L ${xAnchor} ${yBot}`,
            ].join(" ");
            newBrackets.push({ key: `out|${group.category}`, d, lx: xOuter + 4, ly: yMid, side: "out", label: group.category });
          }
        }
      }
      setBrackets(newBrackets);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.querySelectorAll("[data-edge], [data-node='focus']").forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [focus, bySlug, neighborKey]);

  const focusType = typeFor(focus.type);
  const focusEffects = resolveTagEffects(focus.tags, tagConfigFor, focusType?.color ?? "");
  const focusColor = focusEffects.effectiveColor;
  const focusNodeClass = ["node", "focus", ...focusEffects.cssClasses].join(" ");
  const focusEdgeClassStr = focusEffects.edgeCssClasses.join(" ") || undefined;

  return (
    <div className="graph" data-brackets={showBrackets ? "true" : undefined} data-nav-arriving={(navArriving ?? navArrivingActive) ?? undefined} ref={(el) => { (root as React.MutableRefObject<HTMLDivElement | null>).current = el; (graphRef as React.MutableRefObject<HTMLDivElement | null>).current = el; }} tabIndex={-1} aria-label="Artifact graph">
      <svg className="edges" width="100%" height="100%" aria-hidden>
        <defs>
          {edges.map((e, i) => (
            <g key={e.key}>
              <linearGradient id={`edge-${i}`} gradientUnits="userSpaceOnUse" x1={e.x1} x2={e.x2} y1="0" y2="0">
                <stop offset="0" style={{ stopColor: `hsl(var(--type-${e.from}))` }} />
                <stop offset="1" style={{ stopColor: `hsl(var(--type-${e.to}))` }} />
              </linearGradient>
              <marker id={`arrow-${i}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
                <path d="M 0 0 L 10 5 L 0 10 z" style={{ fill: `hsl(var(--type-${e.to}))` }} />
              </marker>
            </g>
          ))}
        </defs>
        {showBrackets && brackets.map((b) => {
          // Split label into at most two lines at a word boundary.
          // 80px clip width at ~6px per char (11px bold uppercase) ≈ 13 chars per line.
          const MAX_LINE = 13;
          const words = b.label.split(" ");
          let line1 = "";
          let line2 = "";
          for (const word of words) {
            if (line1 === "") {
              line1 = word;
            } else if (line2 === "") {
              const candidate = `${line1} ${word}`;
              if (candidate.length <= MAX_LINE) {
                line1 = candidate;
              } else {
                line2 = word;
              }
            } else {
              line2 = `${line2} ${word}`;
            }
          }
          const twoLines = line2 !== "";
          const lineH = 13; // px between baselines
          return (
            <g key={b.key} className="category-bracket">
              <path d={b.d} />
              <text
                x={b.lx}
                y={b.ly - (twoLines ? lineH / 2 : 0)}
                dominantBaseline="middle"
                textAnchor={b.side === "in" ? "end" : "start"}
              >
                <tspan x={b.lx} dy="0">{line1}</tspan>
                {twoLines && <tspan x={b.lx} dy={lineH}>{line2}</tspan>}
              </text>
            </g>
          );
        })}
        {edges.map((e, i) => (
          <path
            key={e.key}
            d={e.d}
            className={[e.dangling ? "dangling" : undefined, e.edgeClasses || undefined].filter(Boolean).join(" ") || undefined}
            stroke={`url(#edge-${i})`}
            markerEnd={`url(#arrow-${i})`}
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
              style={{ left: e.x, top: e.y, ...colorVars(e.to) }}
              title={e.label}
            >
              {e.label}
            </span>
          ),
      )}

      <div className="col in" aria-label="Incoming relationships">
        {model.incoming.length === 0 && <span className="none">No incoming relationships</span>}
        {model.incoming.map((n, i) => (
          <NeighborNode key={n.slug} side="incoming" neighbor={n} onFocus={(slug) => triggerNav("left", slug)}
            selected={selectedSlug === n.slug}
            groupStart={i > 0 && n.category !== undefined && n.category !== model.incoming[i - 1]!.category} />
        ))}
      </div>

      <div
        className={focusNodeClass}
        data-node="focus"
        data-color={focusColor}
        data-edge-classes={focusEdgeClassStr}
        aria-current="true"
        data-graph-cursor={!selectedSlug || selectedSlug === focus.slug ? "true" : undefined}
        style={colorVars(focusColor)}
      >
        <TypeBadge color={focusColor} icon={focusType?.icon ?? "File"} size={44} />
        <div className="text">
          <div className="n">{focus.name}</div>
          <div className="node-meta">
            <TypeChip color={focusColor} name={focus.type} />
            {focusEffects.iconEntries.length > 0 && (
              <TagIcons iconEntries={focusEffects.iconEntries} size={13} />
            )}
          </div>
        </div>
      </div>

      <div className="col out" aria-label="Outgoing relationships">
        {model.outgoing.length === 0 && <span className="none">No outgoing relationships</span>}
        {model.outgoing.map((n, i) => (
          <NeighborNode key={n.slug} side="outgoing" neighbor={n} onFocus={(slug) => triggerNav("right", slug)}
            selected={selectedSlug === n.slug}
            groupStart={i > 0 && n.category !== undefined && n.category !== model.outgoing[i - 1]!.category} />
        ))}
      </div>
    </div>
  );
}

function NeighborNode({
  side,
  neighbor,
  onFocus,
  selected = false,
  groupStart = false,
}: {
  side: "incoming" | "outgoing";
  neighbor: Neighbor;
  onFocus: (slug: string) => void;
  selected?: boolean;
  groupStart?: boolean;
}) {
  const { typeFor, tagConfigFor } = useData();
  const attrs = {
    "data-edge": `${side}|${neighbor.slug}`,
    "data-labels": neighbor.labels.join("\u0000"),
    "data-dangling": String(!neighbor.exists),
    "data-category": neighbor.category ?? "",
  };
  if (!neighbor.exists || !neighbor.artifact) {
    return (
      <div className="node missing" {...attrs} style={{ marginTop: groupStart ? 16 : undefined }} title="No artifact with this slug exists (dangling link)">
        <div className="text">
          <div className="n mono">{neighbor.slug}</div>
          <div className="t">Missing artifact</div>
        </div>
      </div>
    );
  }
  const type = typeFor(neighbor.artifact.type);
  const effects = resolveTagEffects(neighbor.artifact.tags, tagConfigFor, type?.color ?? "");
  const effectiveColor = effects.effectiveColor;
  const nodeClass = ["node", ...effects.cssClasses].join(" ");
  const edgeClassStr = effects.edgeCssClasses.join(" ") || undefined;
  return (
    <button
      type="button"
      className={nodeClass}
      {...attrs}
      data-color={effectiveColor}
      data-edge-classes={edgeClassStr}
      data-graph-cursor={selected ? "true" : undefined}
      style={{ ...colorVars(effectiveColor), marginTop: groupStart ? 16 : undefined }}
      onClick={() => onFocus(neighbor.slug)}
    >
      <TypeBadge color={effectiveColor} icon={type?.icon ?? "File"} size={32} />
      <span className="text">
        <span className="n" style={{ display: "block" }}>{neighbor.artifact.name}</span>
        <span className="node-meta">
          <TypeChip color={effectiveColor} name={neighbor.artifact.type} />
          {effects.iconEntries.length > 0 && (
            <TagIcons iconEntries={effects.iconEntries} size={12} />
          )}
        </span>
      </span>
    </button>
  );
}
