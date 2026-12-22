import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, Plus, Search, Shapes, Tag } from "lucide-react";
import type { ArtifactSummary, StorySummary } from "../shared/types";
import { useData } from "./data";
import { TypeBadge, TypeChip } from "./icons";
import { loadRecent, resolveRecentItems } from "./recent";
import { navigate } from "./route";
import { searchArtifacts, searchStories } from "./search";

export type QuickActionId = "artifact" | "type" | "tag" | "story";

interface ActionEntry {
  id: QuickActionId;
  label: string;
  description: string;
  keywords: string;
  icon: typeof Plus;
  disabled?: boolean;
}

type PaletteEntry =
  | { key: string; kind: "action"; action: ActionEntry; disabled?: boolean }
  | { key: string; kind: "artifact"; artifact: ArtifactSummary; disabled?: false }
  | { key: string; kind: "story"; story: StorySummary; disabled?: false };

interface PaletteSection {
  id: string;
  label: string;
  entries: PaletteEntry[];
}

const ACTION_DEFS: Omit<ActionEntry, "disabled">[] = [
  {
    id: "artifact",
    label: "Add Artifact",
    description: "Create a new artifact",
    keywords: "new create add artifact",
    icon: Plus,
  },
  {
    id: "type",
    label: "Add Artifact Type",
    description: "Create a new artifact type",
    keywords: "new create add artifact type shape",
    icon: Shapes,
  },
  {
    id: "tag",
    label: "Add Tag",
    description: "Configure a new tag",
    keywords: "new create add tag hashtag label",
    icon: Tag,
  },
  {
    id: "story",
    label: "Add Story",
    description: "Create a new story",
    keywords: "new create add story flow",
    icon: BookOpen,
  },
];

function matchesAction(action: ActionEntry, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = `${action.label} ${action.description} ${action.keywords}`.toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

function findNextEnabled(entries: PaletteEntry[], from: number, dir: 1 | -1): number {
  let i = from;
  while (i >= 0 && i < entries.length) {
    if (!entries[i]!.disabled) return i;
    i += dir;
  }
  return from;
}

export function CommandPalette({
  onClose,
  onAction,
}: {
  onClose: () => void;
  onAction: (action: QuickActionId) => void;
}) {
  const { artifacts, bySlug, stories, types, typeFor } = useData();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current!;
    if (!dialog.open) dialog.showModal();
    inputRef.current?.focus();
    return () => dialog.close();
  }, []);

  const storiesById = useMemo(() => new Map(stories.map((s) => [s.id, s])), [stories]);
  const recentRaw = useMemo(() => loadRecent(), []);
  const recentItems = useMemo(
    () => resolveRecentItems(recentRaw, bySlug, storiesById),
    [recentRaw, bySlug, storiesById],
  );

  const actions = useMemo<ActionEntry[]>(
    () =>
      ACTION_DEFS.map((def) =>
        def.id === "artifact" && types.length === 0
          ? { ...def, disabled: true, description: "Create an artifact type first" }
          : def,
      ),
    [types.length],
  );

  const trimmed = query.trim();

  const sections = useMemo<PaletteSection[]>(() => {
    if (trimmed === "") {
      const list: PaletteSection[] = [];
      if (recentItems.length > 0) {
        list.push({
          id: "recent",
          label: "Recent",
          entries: recentItems.map((item) =>
            item.kind === "artifact"
              ? { key: `recent-a-${item.artifact.slug}`, kind: "artifact", artifact: item.artifact }
              : { key: `recent-s-${item.story.id}`, kind: "story", story: item.story },
          ),
        });
      }
      list.push({
        id: "actions",
        label: "Actions",
        entries: actions.map((action) => ({
          key: `action-${action.id}`,
          kind: "action",
          action,
          disabled: action.disabled,
        })),
      });
      return list;
    }

    const list: PaletteSection[] = [];
    const matchedArtifacts = searchArtifacts(artifacts, trimmed, 8);
    if (matchedArtifacts.length > 0) {
      list.push({
        id: "artifacts",
        label: "Artifacts",
        entries: matchedArtifacts.map((artifact) => ({
          key: `a-${artifact.slug}`,
          kind: "artifact",
          artifact,
        })),
      });
    }
    const matchedStories = searchStories(stories, trimmed, 8);
    if (matchedStories.length > 0) {
      list.push({
        id: "stories",
        label: "Stories",
        entries: matchedStories.map((story) => ({
          key: `s-${story.id}`,
          kind: "story",
          story,
        })),
      });
    }
    const matchedActions = actions.filter((a) => matchesAction(a, trimmed));
    if (matchedActions.length > 0) {
      list.push({
        id: "actions",
        label: "Actions",
        entries: matchedActions.map((action) => ({
          key: `action-${action.id}`,
          kind: "action",
          action,
          disabled: action.disabled,
        })),
      });
    }
    return list;
  }, [trimmed, recentItems, actions, artifacts, stories]);

  const flat = useMemo(() => sections.flatMap((s) => s.entries), [sections]);

  const firstEnabled = useMemo(() => {
    const idx = flat.findIndex((e) => !e.disabled);
    return idx >= 0 ? idx : 0;
  }, [flat]);

  const activeIndex = flat[active] && !flat[active].disabled ? active : firstEnabled;

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, flat]);

  const activate = (entry: PaletteEntry | undefined) => {
    if (!entry || entry.disabled) return;
    onClose();
    if (entry.kind === "action") {
      onAction(entry.action.id);
    } else if (entry.kind === "artifact") {
      navigate({ view: "artifacts", id: entry.artifact.slug });
    } else {
      navigate({ view: "stories", id: entry.story.id });
    }
  };

  let runningIndex = 0;

  return (
    <dialog
      ref={dialogRef}
      className="cmd-palette"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <h2 id={titleId} className="sr-only">
        Quick actions and search
      </h2>
      <div className="cmd-palette-input-row">
        <Search size={18} aria-hidden className="cmd-palette-search-icon" />
        <input
          ref={inputRef}
          className="cmd-palette-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={flat[activeIndex] && !flat[activeIndex].disabled ? `${listId}-${activeIndex}` : undefined}
          placeholder="Search artifacts, stories, or actions…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              const next = findNextEnabled(flat, activeIndex + 1, 1);
              if (next < flat.length && !flat[next]?.disabled) setActive(next);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              const prev = findNextEnabled(flat, activeIndex - 1, -1);
              if (prev >= 0 && !flat[prev]?.disabled) setActive(prev);
            } else if (e.key === "Enter") {
              e.preventDefault();
              activate(flat[activeIndex]);
            }
          }}
        />
        <kbd className="cs-kbd">Esc</kbd>
      </div>

      <div className="cmd-palette-list" role="listbox" id={listId} ref={listRef}>
        {sections.length === 0 ? (
          <div className="cmd-palette-empty">No results match "{trimmed}"</div>
        ) : (
          sections.map((section) => (
            <div key={section.id} role="group" aria-labelledby={`${listId}-group-${section.id}`} className="cmd-palette-group">
              <div id={`${listId}-group-${section.id}`} className="cmd-palette-heading">
                {section.label}
              </div>
              {section.entries.map((entry) => {
                const index = runningIndex++;
                const selected = index === activeIndex && !entry.disabled;
                let content: ReactNode;
                if (entry.kind === "action") {
                  const Icon = entry.action.icon;
                  content = (
                    <>
                      <span className="cmd-palette-icon" aria-hidden>
                        <Icon size={15} />
                      </span>
                      <span className="cmd-palette-text">
                        <span className="cmd-palette-label">{entry.action.label}</span>
                        <span className="cmd-palette-sub">{entry.action.description}</span>
                      </span>
                    </>
                  );
                } else if (entry.kind === "artifact") {
                  const type = typeFor(entry.artifact.type);
                  content = (
                    <>
                      <TypeBadge color={type?.color ?? ""} icon={type?.icon ?? "File"} size={28} />
                      <span className="cmd-palette-text">
                        <span className="cmd-palette-label">{entry.artifact.name}</span>
                        <TypeChip color={type?.color ?? ""} name={entry.artifact.type} />
                      </span>
                    </>
                  );
                } else {
                  content = (
                    <>
                      <span className="cmd-palette-icon cmd-palette-icon--story" aria-hidden>
                        <BookOpen size={15} />
                      </span>
                      <span className="cmd-palette-text">
                        <span className="cmd-palette-label">{entry.story.name}</span>
                        <span className="cmd-palette-sub">{entry.story.category}</span>
                      </span>
                    </>
                  );
                }
                return (
                  <div
                    key={entry.key}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={entry.disabled || undefined}
                    className={`cmd-palette-item${entry.disabled ? " is-disabled" : ""}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      activate(entry);
                    }}
                    onMouseEnter={() => {
                      if (!entry.disabled) setActive(index);
                    }}
                  >
                    {content}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      <div className="cmd-palette-footer" aria-hidden>
        <span>
          <kbd className="cs-kbd">↑</kbd>
          <kbd className="cs-kbd">↓</kbd> navigate
        </span>
        <span>
          <kbd className="cs-kbd">Enter</kbd> select
        </span>
        <span>
          <kbd className="cs-kbd">Esc</kbd> close
        </span>
      </div>
    </dialog>
  );
}
