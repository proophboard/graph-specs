import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { useData } from "./data";
import { TypeBadge, TypeChip } from "./icons";
import { searchArtifacts } from "./search";

export interface ArtifactSearchHandle {
  focus: () => void;
}

/** Combobox: type to find an artifact by name, type or slug; Enter or click focuses it. */
export const ArtifactSearch = forwardRef<ArtifactSearchHandle, { onPick: (slug: string) => void }>(function ArtifactSearch({ onPick }, ref) {
  const { artifacts, typeFor } = useData();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({
    focus: () => {
      input.current?.focus();
      input.current?.select();
    },
  }));

  // Allow other components (e.g. tag chip clicks) to set the search query programmatically.
  useEffect(() => {
    const handler = (e: Event) => {
      const q = (e as CustomEvent<string>).detail;
      setQuery(q);
      setActive(0);
      setOpen(true);
      setTimeout(() => {
        input.current?.focus();
        input.current?.select();
      }, 0);
    };
    window.addEventListener("graph-specs:search", handler);
    return () => window.removeEventListener("graph-specs:search", handler);
  }, []);

  const results = useMemo(() => searchArtifacts(artifacts, query), [artifacts, query]);

  const pick = (slug: string) => {
    onPick(slug);
    setQuery("");
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className="search">
      <Search size={16} aria-hidden />
      <input
        ref={input}
        className="input"
        type="search"
        role="combobox"
        aria-label="Search artifacts"
        aria-expanded={open && query.trim() !== ""}
        aria-controls={listId}
        aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
        placeholder="Search artifacts"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && results[active]) {
            e.preventDefault();
            pick(results[active].slug);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {open && query.trim() !== "" && (
        <ul className="results" role="listbox" id={listId}>
          {results.length === 0 && <li className="none">No artifact matches "{query.trim()}"</li>}
          {results.map((a, i) => {
            const type = typeFor(a.type);
            return (
              <li
                key={a.slug}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep focus until we handled the pick
                  pick(a.slug);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <TypeBadge color={type?.color ?? ""} icon={type?.icon ?? "File"} size={26} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontWeight: 500 }}>{a.name}</span>
                  <TypeChip color={type?.color ?? ""} name={a.type} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
