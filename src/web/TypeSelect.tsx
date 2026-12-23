import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useData, type TypeEntry } from "./data";
import { TypeBadge } from "./icons";

/**
 * Artifact type picker: a combobox field showing the type's badge and name, with a styled listbox of all types
 * grouped by category. Typing filters the list by type name or category; arrow keys move through the filtered
 * options, Enter picks, Esc closes. Replaces a native <select>, whose option list cannot show icons. Focus stays
 * on the input; the active option is announced via aria-activedescendant. Works inside a modal <dialog>.
 */
export function TypeSelect({ id, value, onChange }: { id?: string; value: string; onChange: (name: string) => void }) {
  const { types, typeFor } = useData();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const current = typeFor(value);

  // While open, the query filters; while closed it is cleared so navigation targets the full list.
  const filtered = useMemo(
    () => (open ? filterTypes(types, query) : types),
    [types, open, query],
  );
  const groups = useMemo(() => groupByCategory(filtered), [filtered]);
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const currentIndex = Math.max(0, flat.findIndex((t) => t === current));

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, close]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = () => {
    setQuery("");
    setActive(currentIndex);
    setOpen(true);
    requestAnimationFrame(() => input.current?.select());
  };

  const pick = useCallback(
    (index: number) => {
      const type = flat[index];
      if (type) onChange(type.name);
      close();
    },
    [flat, onChange, close],
  );

  const onKeyDown = (e: KeyboardEvent) => {
    const last = flat.length - 1;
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
        return open ? pick(active) : show();
      case "Escape":
        if (open) {
          // close the list, not the surrounding dialog
          e.preventDefault();
          e.stopPropagation();
          close();
        }
        return;
      case "Tab":
        return close();
    }
  };

  return (
    <div className="type-select" ref={wrap}>
      <div className="type-select-button" aria-expanded={open}>
        {current && <TypeBadge color={current.color} icon={current.icon} size={26} />}
        <input
          id={id}
          ref={input}
          className="type-select-input"
          type="text"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && flat[active] ? `${listId}-${active}` : undefined}
          placeholder="Choose a type"
          value={open ? query : current?.name ?? value}
          autoComplete="off"
          spellCheck={false}
          onFocus={show}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(currentIndex);
          }}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="type-select-chevron"
          tabIndex={-1}
          aria-hidden
          onClick={() => (open ? close() : show())}
        >
          <ChevronDown size={18} aria-hidden className="chevron" />
        </button>
      </div>
      {open && (
        <ul className="type-options" role="listbox" id={listId} ref={list} aria-label="Artifact types">
          {types.length === 0 ? (
            <li className="type-options-empty">No types defined yet.</li>
          ) : flat.length === 0 ? (
            <li className="type-options-empty">No types match.</li>
          ) : (
            groups.map(({ category, items }) => (
              <li key={category} className="type-options-group">
                <div className="type-options-group-label">{category}</div>
                <ul>
                  {items.map((t) => {
                    const index = flat.indexOf(t);
                    return (
                      <TypeOption
                        key={t.file}
                        id={`${listId}-${index}`}
                        index={index}
                        type={t}
                        selected={t === current}
                        active={index === active}
                        onHover={setActive}
                        onPick={pick}
                      />
                    );
                  })}
                </ul>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

/** Keeps types whose name or category contains the query (case-insensitive), preserving order. */
function filterTypes(types: TypeEntry[], query: string): TypeEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return types;
  return types.filter(
    (t) => t.name.toLowerCase().includes(q) || (t.category ?? "").toLowerCase().includes(q),
  );
}

/** Same grouping as TypesView: uncategorized types fall into a trailing "Misc" group. */
function groupByCategory(types: TypeEntry[]): { category: string; items: TypeEntry[] }[] {
  const MISC = "Misc";
  const order: string[] = [];
  const map = new Map<string, TypeEntry[]>();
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

interface OptionProps {
  id: string;
  index: number;
  type: TypeEntry;
  selected: boolean;
  active: boolean;
  onHover: (index: number) => void;
  onPick: (index: number) => void;
}

/** One row; memoized so moving the highlight only re-renders the two rows whose state changed. */
const TypeOption = memo(function TypeOption({ id, index, type, selected, active, onHover, onPick }: OptionProps) {
  return (
    <li
      id={id}
      data-index={index}
      role="option"
      aria-selected={selected}
      className={active ? "active" : undefined}
      onMouseEnter={() => onHover(index)}
      onMouseDown={(e) => e.preventDefault() /* keep focus on the input */}
      onClick={() => onPick(index)}
    >
      <TypeBadge color={type.color} icon={type.icon} size={26} />
      <span className="name">{type.name}</span>
      {selected && <Check size={16} aria-hidden className="check" />}
    </li>
  );
});
