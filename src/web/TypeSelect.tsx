import { memo, useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useData, type TypeEntry } from "./data";
import { TypeBadge } from "./icons";

/**
 * Artifact type picker: a button showing the type's badge and name, with a styled listbox of all types.
 * Replaces a native <select>, whose option list cannot show icons. Focus stays on the button; the active option
 * is announced via aria-activedescendant. Keys: Up/Down/Home/End move, Enter/Space pick, Esc closes,
 * letters jump to the next type starting with them. Works inside a modal <dialog> (the list is positioned in it).
 */
export function TypeSelect({ id, value, onChange }: { id?: string; value: string; onChange: (name: string) => void }) {
  const { types, typeFor } = useData();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const current = typeFor(value);
  const currentIndex = Math.max(0, types.findIndex((t) => t === current));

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
  const pick = useCallback(
    (index: number) => {
      const type = types[index];
      if (type) onChange(type.name);
      setOpen(false);
    },
    [types, onChange],
  );

  const onKeyDown = (e: KeyboardEvent) => {
    const last = types.length - 1;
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
          setOpen(false);
        }
        return;
      case "Tab":
        return setOpen(false);
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const letter = e.key.toLowerCase();
          const from = open ? active : currentIndex;
          const order = [...types.keys()].map((i) => (from + 1 + i) % types.length);
          const hit = order.find((i) => types[i]!.name.toLowerCase().startsWith(letter));
          if (hit !== undefined) {
            if (open) move(hit);
            else {
              e.preventDefault();
              onChange(types[hit]!.name);
            }
          }
        }
    }
  };

  return (
    <div className="type-select" ref={wrap}>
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
            <TypeBadge color={current.color} icon={current.icon} size={26} />
            <span className="name">{current.name}</span>
          </>
        ) : (
          <span className="name muted">{value || "Choose a type"}</span>
        )}
        <ChevronDown size={18} aria-hidden className="chevron" />
      </button>
      {open && (
        <ul className="type-options" role="listbox" id={listId} ref={list} aria-label="Artifact types">
          {types.map((t, i) => (
            <TypeOption
              key={t.file}
              id={`${listId}-${i}`}
              index={i}
              type={t}
              selected={t === current}
              active={i === active}
              onHover={setActive}
              onPick={pick}
            />
          ))}
        </ul>
      )}
    </div>
  );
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
      onMouseDown={(e) => e.preventDefault() /* keep focus on the button */}
      onClick={() => onPick(index)}
    >
      <TypeBadge color={type.color} icon={type.icon} size={26} />
      <span className="name">{type.name}</span>
      {selected && <Check size={16} aria-hidden className="check" />}
    </li>
  );
});
