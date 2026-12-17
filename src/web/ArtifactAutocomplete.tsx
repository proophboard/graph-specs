import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { ArtifactSummary } from "../shared/types";
import { queryArtifacts } from "./artifact-autocomplete";
import { useData } from "./data";
import { TypeBadge, TypeChip } from "./icons";
import { useViewportPopupPosition } from "./useViewportPopupPosition";

/** What the user picked: an existing artifact, or "create a new one" (prefilled from the query). */
export type ArtifactPick =
  | { kind: "artifact"; artifact: ArtifactSummary }
  | { kind: "new"; name: string; type: string | undefined };

export interface ArtifactAutocompleteHandle {
  setSelectedIndex: (index: number) => void;
  getSelectedIndex: () => number;
  getFilteredCount: () => number;
  selectCurrent: () => void;
}

interface Props {
  query: string;
  position: { top: number; left: number };
  onSelect: (pick: ArtifactPick) => void;
}

/**
 * Popup of the `/artifacts` autocomplete. Same mechanism as prooph board's MonacoElementAutocomplete: the editor
 * owns the open state and forwards arrow keys / Enter through the imperative handle; mouse picks use onMouseDown
 * with preventDefault so the editor keeps focus.
 */
export const ArtifactAutocomplete = forwardRef<ArtifactAutocompleteHandle, Props>(function ArtifactAutocomplete(
  { query, position, onSelect },
  ref,
) {
  const { artifacts, types, typeFor } = useData();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selectedRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const adjustedPosition = useViewportPopupPosition(containerRef, position);

  const result = queryArtifacts(artifacts, types, query);
  const newType = result.types.length === 1 ? result.types[0] : undefined;
  const picks: ArtifactPick[] = [
    ...result.items.map((artifact): ArtifactPick => ({ kind: "artifact", artifact })),
    ...(types.length > 0 ? [{ kind: "new", name: result.nameQuery, type: newType?.name } as ArtifactPick] : []),
  ];

  useImperativeHandle(ref, () => ({
    setSelectedIndex: (i: number) => {
      if (picks.length === 0) return;
      setSelectedIndex(((i % picks.length) + picks.length) % picks.length);
    },
    getSelectedIndex: () => selectedIndex,
    getFilteredCount: () => picks.length,
    selectCurrent: () => {
      if (picks[selectedIndex]) onSelect(picks[selectedIndex]);
    },
  }));

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  // Like in prooph board: never hide while open, otherwise arrow keys are captured with no visible target.
  if (picks.length === 0) {
    return (
      <div ref={containerRef} className="ac-popup" style={adjustedPosition}>
        <div className="ac-empty">
          No artifact types yet. <span className="muted">Press Esc to close.</span>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="ac-popup" style={adjustedPosition} role="listbox" aria-label="Link an artifact">
      {result.types.length > 0 && (
        <div className="ac-filter">
          Type:{" "}
          {result.types.map((t) => (
            <TypeChip key={t.file} color={t.color} name={t.name} />
          ))}
        </div>
      )}
      {result.items.length === 0 && <div className="ac-empty">No matching artifacts.</div>}
      {picks.map((pick, idx) => {
        const selected = idx === selectedIndex;
        const common = {
          ref: selected ? selectedRef : null,
          role: "option",
          "aria-selected": selected,
          className: `ac-item${selected ? " selected" : ""}${pick.kind === "new" ? " new" : ""}`,
          onMouseDown: (e: React.MouseEvent) => {
            e.preventDefault();
            onSelect(pick);
          },
          onMouseEnter: () => setSelectedIndex(idx),
        };
        if (pick.kind === "new") {
          return (
            <div key="__new" {...common}>
              <span className="ac-plus">
                <Plus size={16} aria-hidden />
              </span>
              <span className="ac-text">
                <span className="ac-name">{pick.name ? `New artifact “${pick.name}”` : "New artifact…"}</span>
                {newType && <TypeChip color={newType.color} name={newType.name} />}
              </span>
            </div>
          );
        }
        const type = typeFor(pick.artifact.type);
        return (
          <div key={pick.artifact.slug} {...common}>
            <TypeBadge color={type?.color ?? ""} icon={type?.icon ?? "File"} size={26} />
            <span className="ac-text">
              <span className="ac-name">{pick.artifact.name}</span>
              <TypeChip color={type?.color ?? ""} name={pick.artifact.type} />
            </span>
          </div>
        );
      })}
    </div>
  );
});
