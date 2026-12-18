import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Filter, X } from "lucide-react";
import { useData } from "./data";
import { colorVars } from "./icons";
import type { GraphFilter } from "./useGraphFilter";

/** Groups type entries by their category, same logic as TypesView. */
function groupByCategory<T extends { name: string; category?: string }>(
  types: T[],
): { category: string; items: T[] }[] {
  const MISC = "Misc";
  const order: string[] = [];
  const map = new Map<string, T[]>();
  for (const t of types) {
    const cat = t.category ?? MISC;
    if (!map.has(cat)) {
      map.set(cat, []);
      order.push(cat);
    }
    map.get(cat)!.push(t);
  }
  if (order.includes(MISC) && order[order.length - 1] !== MISC) {
    order.splice(order.indexOf(MISC), 1);
    order.push(MISC);
  }
  return order.map((cat) => ({ category: cat, items: map.get(cat)! }));
}

interface GraphFilterProps {
  filter: GraphFilter;
  activeCount: number;
  onToggleType: (typeName: string) => void;
  onToggleCategoryTypes: (typeNames: string[], checked: boolean) => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onClear: () => void;
}

export function GraphFilter({
  filter,
  activeCount,
  onToggleType,
  onToggleCategoryTypes,
  onAddTag,
  onRemoveTag,
  onClear,
}: GraphFilterProps) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="graph-filter-wrap" ref={wrap}>
      <button
        type="button"
        className={`btn ghost icon graph-filter-btn${activeCount > 0 ? " active" : ""}`}
        aria-label="Filter graph"
        title="Filter graph"
        aria-pressed={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Filter size={18} aria-hidden />
        {activeCount > 0 && (
          <span className="graph-filter-badge" aria-label={`${activeCount} active filter${activeCount === 1 ? "" : "s"}`}>
            {activeCount}
          </span>
        )}
      </button>
      {open && (
        <GraphFilterPopover
          filter={filter}
          onToggleType={onToggleType}
          onToggleCategoryTypes={onToggleCategoryTypes}
          onAddTag={onAddTag}
          onRemoveTag={onRemoveTag}
          onClear={onClear}
          activeCount={activeCount}
        />
      )}
    </div>
  );
}

function GraphFilterPopover({
  filter,
  onToggleType,
  onToggleCategoryTypes,
  onAddTag,
  onRemoveTag,
  onClear,
  activeCount,
}: {
  filter: GraphFilter;
  onToggleType: (typeName: string) => void;
  onToggleCategoryTypes: (typeNames: string[], checked: boolean) => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onClear: () => void;
  activeCount: number;
}) {
  const { types } = useData();
  const groups = useMemo(() => groupByCategory(types), [types]);

  return (
    <div className="graph-filter-popover" role="dialog" aria-label="Graph filters">
      <div className="graph-filter-header">
        <span className="graph-filter-title">Filter</span>
        {activeCount > 0 && (
          <button type="button" className="btn ghost sm" onClick={onClear} title="Clear all filters">
            <X size={14} aria-hidden /> Clear all
          </button>
        )}
      </div>

      {/* Types section */}
      <div className="graph-filter-section">
        <div className="graph-filter-section-label">Types</div>
        {groups.map(({ category, items }) => {
          const categoryTypeNames = items.map((t) => t.name);
          const checkedCount = categoryTypeNames.filter((n) => filter.types.includes(n)).length;
          const allChecked = checkedCount === categoryTypeNames.length;
          const someChecked = checkedCount > 0 && !allChecked;
          return (
            <div key={category} className="graph-filter-category">
              <label className="graph-filter-category-row">
                <input
                  type="checkbox"
                  checked={allChecked}
                  ref={(el) => {
                    if (el) el.indeterminate = someChecked;
                  }}
                  onChange={(e) => onToggleCategoryTypes(categoryTypeNames, e.target.checked)}
                  aria-label={`${category} (all types)`}
                />
                <span className="graph-filter-category-name">{category}</span>
              </label>
              <div className="graph-filter-types">
                {items.map((t) => (
                  <label key={t.name} className="graph-filter-type-row">
                    <input
                      type="checkbox"
                      checked={filter.types.includes(t.name)}
                      onChange={() => onToggleType(t.name)}
                    />
                    <span
                      className="graph-filter-type-chip chip"
                      style={colorVars(t.color)}
                    >
                      {t.name}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          );
        })}
        {types.length === 0 && (
          <p className="graph-filter-empty">No types defined yet.</p>
        )}
      </div>

      {/* Tags section */}
      <div className="graph-filter-section">
        <div className="graph-filter-section-label">Tags</div>
        <TagFilterInput activeTags={filter.tags} onAdd={onAddTag} />
        {filter.tags.length > 0 && (
          <div className="graph-filter-active-tags">
            {filter.tags.map((tag) => (
              <ActiveTagBadge key={tag} tag={tag} onRemove={onRemoveTag} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ActiveTagBadge({ tag, onRemove }: { tag: string; onRemove: (tag: string) => void }) {
  const { tagConfigFor } = useData();
  const cfg = tagConfigFor(tag);
  return (
    <span className={`graph-filter-active-tag${cfg?.color ? " graph-filter-active-tag--colored" : ""}`} style={cfg?.color ? colorVars(cfg.color) : undefined}>
      <span className="graph-filter-active-tag-label">#{tag}</span>
      <button
        type="button"
        className="graph-filter-active-tag-remove"
        aria-label={`Remove #${tag} filter`}
        onClick={() => onRemove(tag)}
      >
        <X size={11} aria-hidden />
      </button>
    </span>
  );
}

function TagFilterInput({
  activeTags,
  onAdd,
}: {
  activeTags: string[];
  onAdd: (tag: string) => void;
}) {
  const { artifacts, tagConfigs } = useData();
  const [query, setQuery] = useState("");
  const [dropOpen, setDropOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [dropRect, setDropRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // All known tags: from tag configs + all tags used in artifacts, deduped, sorted.
  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const tc of tagConfigs) set.add(tc.name);
    for (const a of artifacts) for (const t of a.tags) set.add(t);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [artifacts, tagConfigs]);

  const q = query.trim().replace(/^#/, "").toLowerCase();
  const suggestions = useMemo(() => {
    return allTags.filter(
      (t) => !activeTags.includes(t) && (q === "" || t.toLowerCase().includes(q)),
    );
  }, [allTags, activeTags, q]);

  const openDrop = () => {
    if (inputRef.current) {
      const r = inputRef.current.getBoundingClientRect();
      setDropRect({ top: r.bottom + 4, left: r.left, width: r.width });
    }
    setDropOpen(true);
  };

  const pick = (tag: string) => {
    onAdd(tag);
    setQuery("");
    setDropOpen(false);
    inputRef.current?.focus();
  };

  return (
    <div className="graph-filter-tag-input-wrap">
      <input
        ref={inputRef}
        className="input graph-filter-tag-input"
        type="text"
        placeholder="#tag…"
        value={query}
        role="combobox"
        aria-expanded={dropOpen && suggestions.length > 0}
        aria-controls={listId}
        aria-activedescendant={suggestions[activeIdx] ? `${listId}-${activeIdx}` : undefined}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIdx(0);
          openDrop();
        }}
        onFocus={openDrop}
        onBlur={() => setTimeout(() => setDropOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIdx((i) => Math.min(i + 1, suggestions.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIdx((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const tag = suggestions[activeIdx];
            if (tag) pick(tag);
            else if (q !== "" && !activeTags.includes(q)) pick(q);
          } else if (e.key === "Escape") {
            setDropOpen(false);
          }
        }}
      />
      {dropOpen && suggestions.length > 0 && dropRect && (
        <ul
          className="graph-filter-tag-suggestions"
          role="listbox"
          id={listId}
          style={{ position: "fixed", top: dropRect.top, left: dropRect.left, width: dropRect.width }}
        >
          {suggestions.map((tag, i) => (
            <li
              key={tag}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === activeIdx}
              className={i === activeIdx ? "active" : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(tag);
              }}
              onMouseEnter={() => setActiveIdx(i)}
            >
              #{tag}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
