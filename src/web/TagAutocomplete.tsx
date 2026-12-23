import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { TagConfig } from "../shared/types";
import { queryTags } from "./tag-autocomplete";
import { useData } from "./data";
import { LucideByName, colorVars } from "./icons";
import { useViewportPopupPosition } from "./useViewportPopupPosition";

export interface TagAutocompleteHandle {
  setSelectedIndex: (index: number) => void;
  getSelectedIndex: () => number;
  getFilteredCount: () => number;
  selectCurrent: () => void;
}

interface Props {
  query: string;
  position: { top: number; left: number };
  onSelect: (tag: TagConfig & { file: string }) => void;
}

/**
 * Popup for the `#tag` autocomplete in the markdown editor. Same mechanism as
 * ArtifactAutocomplete: the editor owns open state and forwards arrow keys /
 * Enter through the imperative handle; mouse picks use onMouseDown with
 * preventDefault so the editor keeps focus.
 */
export const TagAutocomplete = forwardRef<TagAutocompleteHandle, Props>(function TagAutocomplete(
  { query, position, onSelect },
  ref,
) {
  const { tagConfigs } = useData();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selectedRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const adjustedPosition = useViewportPopupPosition(containerRef, position);

  const { items } = queryTags(tagConfigs, query);

  useImperativeHandle(ref, () => ({
    setSelectedIndex: (i: number) => {
      if (items.length === 0) return;
      setSelectedIndex(((i % items.length) + items.length) % items.length);
    },
    getSelectedIndex: () => selectedIndex,
    getFilteredCount: () => items.length,
    selectCurrent: () => {
      if (items[selectedIndex]) onSelect(items[selectedIndex]);
    },
  }));

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  if (items.length === 0) {
    return (
      <div ref={containerRef} className="ac-popup" style={adjustedPosition}>
        <div className="ac-empty">No matching configured tags.</div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="ac-popup" style={adjustedPosition} role="listbox" aria-label="Insert a tag">
      {items.map((tag, idx) => {
        const selected = idx === selectedIndex;
        return (
          <div
            key={tag.file}
            ref={selected ? selectedRef : null}
            role="option"
            aria-selected={selected}
            className={`ac-item${selected ? " selected" : ""}`}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(tag);
            }}
            onMouseEnter={() => setSelectedIndex(idx)}
          >
            <span
              className="ac-tag-icon"
              style={tag.color ? colorVars(tag.color) : undefined}
            >
              {tag.icon ? (
                <LucideByName name={tag.icon} size={15} />
              ) : (
                <span className="ac-tag-hash" aria-hidden>#</span>
              )}
            </span>
            <span className="ac-text">
              <span className="ac-name">#{tag.name}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
});
