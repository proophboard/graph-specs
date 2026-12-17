import { useLayoutEffect, useRef, useState } from "react";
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
export function Graph({ focus, onFocus }: { focus: ArtifactSummary; onFocus: (slug: string) => void }) {
  const { bySlug, typeFor } = useData();
  const model = buildGraph(focus, bySlug);
  const root = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<EdgeShape[]>([]);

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
    <div className="graph" ref={root}>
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
        {model.incoming.map((n) => (
          <NeighborNode key={n.slug} side="incoming" neighbor={n} onFocus={onFocus} />
        ))}
      </div>

      <div
        className="node focus"
        data-node="focus"
        data-color={focusType?.color ?? ""}
        aria-current="true"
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
        {model.outgoing.map((n) => (
          <NeighborNode key={n.slug} side="outgoing" neighbor={n} onFocus={onFocus} />
        ))}
      </div>
    </div>
  );
}

function NeighborNode({
  side,
  neighbor,
  onFocus,
}: {
  side: "incoming" | "outgoing";
  neighbor: Neighbor;
  onFocus: (slug: string) => void;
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
