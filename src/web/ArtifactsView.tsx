import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Check, Loader, MoreVertical, Pencil, Trash2, X } from "lucide-react";
import type { DeleteArtifactResult } from "../shared/types";
import { api, errorMessage, type ArtifactDetail } from "./api";
import { useData } from "./data";
import { Graph } from "./Graph";
import { GraphFilter } from "./GraphFilter";
import { TypeBadge, TypeChip } from "./icons";
import { MarkdownPanel, type MarkdownPanelHandle } from "./MarkdownPanel";
import { NewArtifactDialog } from "./NewArtifactDialog";
import { navigate } from "./route";
import { useToast } from "./toast";
import { TypeSelect } from "./TypeSelect";
import { ConfirmDialog, Dialog, MenuButton, MenuItem } from "./ui";
import { useGraphFilter } from "./useGraphFilter";

const open = (slug: string | null, replace = false) => navigate({ view: "artifacts", id: slug }, { replace });

export function ArtifactsView({ selected }: { selected: string | null }) {
  const { artifacts, bySlug, types, loaded, error } = useData();
  const { filter, activeCount, toggleType, toggleCategoryTypes, addTag, removeTag, clearFilter } = useGraphFilter();
  const [creating, setCreating] = useState(false);
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const [dialogSlug, setDialogSlug] = useState<string | null>(null);
  const incomingSlug = useRef<string | null>(null);
  const panelRef = useRef<MarkdownPanelHandle>(null);

  // Apply type and tag filters to narrow down the visible artifact set.
  const filteredArtifacts = useMemo(() => {
    if (filter.types.length === 0 && filter.tags.length === 0) return artifacts;
    return artifacts.filter((a) => {
      if (filter.types.length > 0 && !filter.types.includes(a.type)) return false;
      if (filter.tags.length > 0 && !filter.tags.every((tag) => a.tags.includes(tag))) return false;
      return true;
    });
  }, [artifacts, filter]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "n" && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        setCreating(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // By default the first artifact the server returns is focused. Unknown slugs (deleted, renamed) fall back to it.
  const focus = selected ? bySlug.get(selected) : undefined;
  // When a filter is active, only navigate to the first *matching* artifact.
  const focusMatchesFilter = focus
    ? (filter.types.length === 0 || filter.types.includes(focus.type)) &&
      (filter.tags.length === 0 || filter.tags.every((t) => focus.tags.includes(t)))
    : false;
  const first = filteredArtifacts[0];
  useEffect(() => {
    // Don't redirect to first if we're waiting for an incoming slug from an edit.
    if (incomingSlug.current) {
      if (bySlug.has(incomingSlug.current)) incomingSlug.current = null;
      return;
    }
    if (loaded && (!focus || (activeCount > 0 && !focusMatchesFilter)) && first && selected !== first.slug) open(first.slug, true);
  }, [loaded, focus, focusMatchesFilter, first, selected, bySlug, activeCount]);

  return (
    <>
      <section className="main" aria-label="Artifacts">
        <h1 className="sr-only">Artifacts</h1>
        {error && <p className="error-text" style={{ padding: 16 }}>Could not load artifacts: {error}</p>}
        <div className="canvas">
          <div className="canvas-filter-slot">
            <GraphFilter
              filter={filter}
              activeCount={activeCount}
              onToggleType={toggleType}
              onToggleCategoryTypes={toggleCategoryTypes}
              onAddTag={addTag}
              onRemoveTag={removeTag}
              onClear={clearFilter}
            />
          </div>
          {focus && focusMatchesFilter ? (
            <Graph focus={focus} onFocus={(slug) => open(slug)} onFocusRequest={() => {
              panelRef.current?.startEditing();
            }} onDeleteRequest={(slug) => { setDialogSlug(slug); setDialog("delete"); }} onEditRequest={(slug) => { setDialogSlug(slug); setDialog("edit"); }}
              filterSlugs={activeCount > 0 ? new Set(filteredArtifacts.map((a) => a.slug)) : undefined}
            />
          ) : (
            loaded && (
              <div className="empty">
                {filteredArtifacts.length === 0 && artifacts.length > 0 ? (
                  <>
                    <h2>No artifacts match the filter</h2>
                    <p>
                      <button type="button" className="btn ghost sm" onClick={clearFilter}>Clear filter</button>
                    </p>
                  </>
                ) : filteredArtifacts.length === 0 ? (
                  <>
                    <h2>No artifacts yet</h2>
                    <p>
                      {types.length === 0
                        ? "Create an artifact type first, then add artifacts of that type."
                        : "Create the first artifact with “New artifact”."}
                    </p>
                  </>
                ) : null}
              </div>
            )
          )}
        </div>
      </section>
      {focus && focusMatchesFilter && <ArtifactSidebar key={focus.slug} slug={focus.slug} panelRef={panelRef} incomingSlug={incomingSlug} onFocusGraph={() => {
        document.querySelector<HTMLElement>(".graph")?.focus();
      }} onDeleteRequest={() => { setDialogSlug(focus.slug); setDialog("delete"); }} onEditRequest={() => { setDialogSlug(focus.slug); setDialog("edit"); }} />}
      {creating && <NewArtifactDialog onClose={() => setCreating(false)} incomingSlug={incomingSlug} />}
      {dialog === "edit" && dialogSlug && bySlug.get(dialogSlug) && <EditArtifactDialog slug={dialogSlug} name={bySlug.get(dialogSlug)!.name} type={bySlug.get(dialogSlug)!.type} incomingSlug={incomingSlug} onClose={() => setDialog(null)} />}
      {dialog === "delete" && dialogSlug && bySlug.get(dialogSlug) && <DeleteArtifactDialog slug={dialogSlug} name={bySlug.get(dialogSlug)!.name} onClose={() => setDialog(null)} />}
    </>
  );
}

const SIDEBAR_WIDTH_KEY = "graph-specs-sidebar-width";
const SIDEBAR_MIN = 320;
const SIDEBAR_MAX = 860;
const SIDEBAR_DEFAULT = 420;

function useSidebarResize() {
  const [width, setWidth] = useState(() => {
    try {
      const stored = localStorage.getItem(SIDEBAR_WIDTH_KEY);
      return stored ? Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, parseInt(stored, 10))) : SIDEBAR_DEFAULT;
    } catch { return SIDEBAR_DEFAULT; }
  });
  const [resizing, setResizing] = useState(false);
  const startX = useRef(0);
  const startWidth = useRef(0);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    startX.current = e.clientX;
    startWidth.current = width;
    setResizing(true);
  }, [width]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: MouseEvent) => {
      const delta = startX.current - e.clientX;
      const next = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, startWidth.current + delta));
      setWidth(next);
    };
    const onUp = (e: MouseEvent) => {
      const delta = startX.current - e.clientX;
      const final = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, startWidth.current + delta));
      setWidth(final);
      setResizing(false);
      try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(final)); } catch {}
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [resizing]);

  return { width, resizing, onMouseDown };
}

function ArtifactSidebar({ slug, panelRef, incomingSlug, onFocusGraph, onDeleteRequest, onEditRequest }: {
  slug: string;
  panelRef: React.RefObject<MarkdownPanelHandle | null>;
  incomingSlug: React.MutableRefObject<string | null>;
  onFocusGraph?: () => void;
  onDeleteRequest?: () => void;
  onEditRequest?: () => void;
}) {
  const { version, bySlug, typeFor, tagConfigFor, refresh } = useData();
  const [detail, setDetail] = useState<ArtifactDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const { width, resizing, onMouseDown } = useSidebarResize();

  // Esc inside the sidebar (but not inside a dialog) returns focus to the graph.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      // Don't intercept keys when the graph has focus — the graph handles its own shortcuts.
      if (active?.closest?.(".graph")) return;

      const tag = (active as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Escape") {
        if (active?.closest?.("dialog")) return;
        if (active?.closest?.(".md-editor")) return; // Monaco handles its own Esc
        onFocusGraph?.();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        // Delete or Backspace deletes focused artifact
        e.preventDefault();
        onDeleteRequest?.();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "e" && !e.shiftKey && !e.altKey) {
        // Ctrl+E opens edit dialog for focused artifact
        e.preventDefault();
        onEditRequest?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onFocusGraph, onDeleteRequest, onEditRequest]);

  // Reload whenever the data changed (our own saves, other processes), so the view never shows stale markdown.
  useEffect(() => {
    let alive = true;
    api.getArtifact(slug).then(
      (d) => alive && (setDetail(d), setLoadError(null)),
      (e) => alive && setLoadError(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [slug, version]);

  const isKnown = useCallback((s: string) => bySlug.has(s), [bySlug]);
  const summary = bySlug.get(slug);
  const type = summary ? typeFor(summary.type) : undefined;

  return (
    <aside className="sidebar" aria-label={`Artifact ${summary?.name ?? slug}`} style={{ width }}>
      <div
        className={`sidebar-resize-handle${resizing ? " active" : ""}`}
        onMouseDown={onMouseDown}
        aria-hidden
      />
      <div className="sidebar-header">
        <TypeBadge color={type?.color ?? ""} icon={type?.icon ?? "File"} size={40} />
        <div className="title">
          <h2>{summary?.name ?? slug}</h2>
          <div className="sub">
            {summary && <TypeChip color={type?.color ?? ""} name={summary.type} />}{" "}
            v{summary?.version} · <span className="mono">{slug}</span>
          </div>
        </div>
        <MenuButton label="More actions" icon={<MoreVertical size={20} />}>
          {(close) => (
            <>
              <MenuItem icon={<Pencil size={16} aria-hidden />} label="Edit" onSelect={() => { onEditRequest?.(); close(); }} />
              <MenuItem icon={<Trash2 size={16} aria-hidden />} label="Delete" onSelect={() => { onDeleteRequest?.(); close(); }} />
            </>
          )}
        </MenuButton>
      </div>
      <div className="sidebar-body">
        {loadError && <p className="error-text">{loadError}</p>}
        {detail && (
          <MarkdownPanel
            ref={panelRef}
            key={slug}
            slug={slug}
            content={detail.content}
            tagConfigFor={tagConfigFor}
            isKnown={isKnown}
            onOpenArtifact={(s) => open(s)}
            onSaved={() => void refresh()}
          />
        )}
      </div>
    </aside>
  );
}

function EditArtifactDialog({ slug, name: currentName, type: currentType, incomingSlug, onClose }: { slug: string; name: string; type: string; incomingSlug: React.MutableRefObject<string | null>; onClose: () => void }) {
  const { refresh, types } = useData();
  const toast = useToast();
  const [name, setName] = useState(currentName);
  const [type, setType] = useState(currentType);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const promises: Array<Promise<{ newSlug: string }>> = [];
      if (name !== currentName) promises.push(api.renameArtifact({ slug, name }));
      if (type !== currentType) promises.push(api.changeArtifactType({ slug, type }));

      let newSlug = slug;
      if (promises.length > 0) {
        const results = await Promise.all(promises);
        newSlug = results[results.length - 1]!.newSlug;
      }

      // Set the ref before navigating so the fallback suppression is in place
      // before the hashchange re-render fires.
      incomingSlug.current = newSlug;
      open(newSlug, true);
      await refresh();
      toast.success(`Updated.`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog title="Edit artifact" onClose={onClose}>
      <form onSubmit={submit} style={{ padding: 0 }}>
        <div className="field">
          <label htmlFor="edit-type">Type</label>
          <TypeSelect id="edit-type" value={type} onChange={setType} />
        </div>
        <div className="field">
          <label htmlFor="edit-name">Name</label>
          <input id="edit-name" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <p className="muted">Changes are applied together. Links to this artifact are updated everywhere.</p>
        {error && <p className="error-text">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            <X size={18} aria-hidden /> Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || name.trim() === "" || type === currentType && name === currentName}>
            {busy ? <Loader className="animate-spin" size={18} aria-hidden /> : <Check size={18} aria-hidden />} {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteArtifactDialog({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const { refresh, artifacts } = useData();
  const toast = useToast();
  const [check, setCheck] = useState<DeleteArtifactResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.deleteArtifact({ slug, dryRun: true }).then(setCheck, (e) => setError(errorMessage(e)));
  }, [slug]);

  const confirm = async () => {
    setBusy(true);
    try {
      await api.deleteArtifact({ slug });
      await refresh();
      const next = artifacts.find((a) => a.slug !== slug);
      open(next?.slug ?? null, true);
      toast.success(`Deleted ${name}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={`Delete "${name}"?`}
      confirmLabel="Delete"
      danger
      blocked={!check?.deletable}
      busy={busy}
      onConfirm={() => void confirm()}
      onClose={onClose}
    >
      {error && <p className="error-text">{error}</p>}
      {!check && !error && <p className="muted">Checking…</p>}
      {check?.deletable && (
        <>
          <p>
            Deletes {check.files.length} file{check.files.length === 1 ? "" : "s"} (all versions). This can only be undone
            with git.
          </p>
          {check.looseReferences.length > 0 && (
            <div className="notice">
              These files link to it and will point nowhere afterwards:
              <ul className="blockers mono">{check.looseReferences.map((f) => <li key={f}>{f}</li>)}</ul>
            </div>
          )}
        </>
      )}
      {check && !check.deletable && (
        <>
          <p>This artifact is part of relationships and cannot be deleted. Remove the links first:</p>
          <ul className="blockers">
            {check.relationships.map((r) => (
              <li key={`${r.direction}|${r.slug}|${r.label}`}>
                {r.direction === "incoming" ? "from" : "to"} <a href={`#/artifacts/${encodeURIComponent(r.slug)}`}>{r.slug}</a>
                {r.label && <span className="muted"> ({r.label})</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </ConfirmDialog>
  );
}
