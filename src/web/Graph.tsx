import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ArtifactSummary } from "../shared/types";
import { buildGraph, type Neighbor } from "./graph-model";
import { useData } from "./data";
import { TypeBadge, TypeChip, colorVars, tokenOf } from "./icons";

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
}

/**
 * Focused artifact in the middle, incoming relationships on the left (arrows point to the focus), outgoing on the
 * right (arrows point away from it). Labels sit on the edges. Edges are measured from the rendered nodes.
 */
export function Graph({ focus, onFocus, onFocusRequest, onDeleteRequest, onEditRequest }: {
  focus: ArtifactSummary;
  onFocus: (slug: string) => void;
  /** Called when the user wants to move focus to the sidebar editor (Ctrl+D). */
  onFocusRequest?: () => void;
  /** Called when the user wants to delete the focused artifact (Delete key). */
  onDeleteRequest?: (slug: string) => void;
  /** Called when the user wants to open the EditArtifactDialog (Ctrl+E). */
  onEditRequest?: (slug: string) => void;
}) {
  const { bySlug, typeFor } = useData();
  const model = buildGraph(focus, bySlug);
  // Keyboard cursor: col = "in" | "focus" | "out", row = index within the col.
  const [cursor, setCursor] = useState<{ col: "in" | "focus" | "out"; row: number } | null>(null);
  const graphRef = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<EdgeShape[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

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
        if (item && item.col !== "focus") onFocus(item.slug);
        else if (item && item.col === "focus" && onFocusRequest) onFocusRequest();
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
          onFocus(selectedSlug);
        } else if (onFocusRequest) {
          onFocusRequest();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === "n") {
        // Ctrl+N is handled globally in ArtifactsView
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navList, cursor, focus.slug, onFocus, onFocusRequest, onEditRequest, onDeleteRequest]);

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
        });
      });
      setEdges(out);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.querySelectorAll("[data-edge], [data-node='focus']").forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [focus, bySlug]);

  const focusType = typeFor(focus.type);

  return (
    <div className="graph" ref={(el) => { (root as React.MutableRefObject<HTMLDivElement | null>).current = el; (graphRef as React.MutableRefObject<HTMLDivElement | null>).current = el; }} tabIndex={-1} aria-label="Artifact graph">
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
        {edges.map((e, i) => (
          <path
            key={e.key}
            d={e.d}
            className={e.dangling ? "dangling" : undefined}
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
          <NeighborNode key={n.slug} side="incoming" neighbor={n} onFocus={onFocus}
            selected={selectedSlug === n.slug} />
        ))}
      </div>

      <div
        className="node focus"
        data-node="focus"
        data-color={focusType?.color ?? ""}
        aria-current="true"
        data-graph-cursor={!selectedSlug || selectedSlug === focus.slug ? "true" : undefined}
        style={colorVars(focusType?.color ?? "")}
      >
        <TypeBadge color={focusType?.color ?? ""} icon={focusType?.icon ?? "File"} size={44} />
        <div className="text">
          <div className="n">{focus.name}</div>
          <TypeChip color={focusType?.color ?? ""} name={focus.type} />
        </div>
      </div>

      <div className="col out" aria-label="Outgoing relationships">
        {model.outgoing.length === 0 && <span className="none">No outgoing relationships</span>}
        {model.outgoing.map((n, i) => (
          <NeighborNode key={n.slug} side="outgoing" neighbor={n} onFocus={onFocus}
            selected={selectedSlug === n.slug} />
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
}: {
  side: "incoming" | "outgoing";
  neighbor: Neighbor;
  onFocus: (slug: string) => void;
  selected?: boolean;
}) {
  const { typeFor } = useData();
  const attrs = {
    "data-edge": `${side}|${neighbor.slug}`,
    "data-labels": neighbor.labels.join("\u0000"),
    "data-dangling": String(!neighbor.exists),
  };
  if (!neighbor.exists || !neighbor.artifact) {
    return (
      <div className="node missing" {...attrs} title="No artifact with this slug exists (dangling link)">
        <div className="text">
          <div className="n mono">{neighbor.slug}</div>
          <div className="t">Missing artifact</div>
        </div>
      </div>
    );
  }
  const type = typeFor(neighbor.artifact.type);
  return (
    <button
      type="button"
      className="node"
      {...attrs}
      data-color={type?.color ?? ""}
      data-graph-cursor={selected ? "true" : undefined}
      style={colorVars(type?.color ?? "")}
      onClick={() => onFocus(neighbor.slug)}
    >
      <TypeBadge color={type?.color ?? ""} icon={type?.icon ?? "File"} size={32} />
      <span className="text">
        <span className="n" style={{ display: "block" }}>{neighbor.artifact.name}</span>
        <TypeChip color={type?.color ?? ""} name={neighbor.artifact.type} />
      </span>
    </button>
  );
}
