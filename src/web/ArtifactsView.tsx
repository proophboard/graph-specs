import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRightLeft, Check, Pencil, Plus, Shapes, Trash2, X } from "lucide-react";
import type { DeleteArtifactResult } from "../shared/types";
import { api, errorMessage, type ArtifactDetail } from "./api";
import { useData } from "./data";
import { Graph } from "./Graph";
import { TypeBadge, TypeChip } from "./icons";
import { MarkdownPanel, type MarkdownPanelHandle } from "./MarkdownPanel";
import { NewArtifactDialog } from "./NewArtifactDialog";
import { navigate } from "./route";
import { useToast } from "./toast";
import { TypeSelect } from "./TypeSelect";
import { ConfirmDialog, Dialog } from "./ui";

const open = (slug: string | null, replace = false) => navigate({ view: "artifacts", id: slug }, { replace });

export function ArtifactsView({ selected }: { selected: string | null }) {
  const { artifacts, bySlug, types, loaded, error } = useData();
  const [creating, setCreating] = useState(false);
  const panelRef = useRef<MarkdownPanelHandle>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "n" && !e.shiftKey && !e.altKey) {
        const active = document.activeElement as HTMLElement | null;
        // Don't steal from Monaco editor or any input/textarea
        if (active?.closest?.(".md-editor, dialog")) return;
        if (active?.tagName === "INPUT" || active?.tagName === "TEXTAREA") return;
        e.preventDefault();
        setCreating(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // By default the first artifact the server returns is focused. Unknown slugs (deleted, renamed) fall back to it.
  const focus = selected ? bySlug.get(selected) : undefined;
  const first = artifacts[0];
  useEffect(() => {
    if (loaded && !focus && first && selected !== first.slug) open(first.slug, true);
  }, [loaded, focus, first, selected]);

  return (
    <>
      <section className="main" aria-label="Artifacts">
        <h1 className="sr-only">Artifacts</h1>
        {error && <p className="error-text" style={{ padding: 16 }}>Could not load artifacts: {error}</p>}
        <div className="canvas">
          {focus ? (
            <Graph focus={focus} onFocus={(slug) => open(slug)} onFocusRequest={() => {
              panelRef.current?.startEditing();
            }} />
          ) : (
            loaded &&
            !first && (
              <div className="empty">
                <h2>No artifacts yet</h2>
                <p>
                  {types.length === 0
                    ? "Create an artifact type first, then add artifacts of that type."
                    : "Create the first artifact with “New artifact”."}
                </p>
              </div>
            )
          )}
        </div>
      </section>
      {focus && <ArtifactSidebar key={focus.slug} slug={focus.slug} panelRef={panelRef} onFocusGraph={() => {
        document.querySelector<HTMLElement>(".graph")?.focus();
      }} />}
      {creating && <NewArtifactDialog onClose={() => setCreating(false)} />}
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

function ArtifactSidebar({ slug, panelRef, onFocusGraph }: {
  slug: string;
  panelRef: React.RefObject<MarkdownPanelHandle | null>;
  onFocusGraph?: () => void;
}) {
  const { version, bySlug, typeFor, refresh } = useData();
  const [detail, setDetail] = useState<ArtifactDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"rename" | "type" | "delete" | null>(null);

  const { width, resizing, onMouseDown } = useSidebarResize();

  // Esc inside the sidebar (but not inside a dialog) returns focus to the graph.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const active = document.activeElement as HTMLElement | null;
      if (active?.closest?.("dialog")) return;
      if (active?.closest?.(".md-editor")) return; // Monaco handles its own Esc
      onFocusGraph?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onFocusGraph]);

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
      </div>
      <div className="sidebar-body">
        <div className="actions">
          <button type="button" className="btn sm" onClick={() => setDialog("rename")}>
            <Pencil size={16} aria-hidden /> Rename
          </button>
          <button type="button" className="btn sm" onClick={() => setDialog("type")}>
            <Shapes size={16} aria-hidden /> Change type
          </button>
          <button type="button" className="btn sm danger" onClick={() => setDialog("delete")}>
            <Trash2 size={16} aria-hidden /> Delete
          </button>
        </div>
        {loadError && <p className="error-text">{loadError}</p>}
        {detail && (
          <MarkdownPanel
            ref={panelRef}
            key={slug}
            slug={slug}
            content={detail.content}
            isKnown={isKnown}
            onOpenArtifact={(s) => open(s)}
            onSaved={() => void refresh()}
          />
        )}
      </div>
      {dialog === "rename" && summary && <RenameDialog slug={slug} name={summary.name} onClose={() => setDialog(null)} />}
      {dialog === "type" && summary && <ChangeTypeDialog slug={slug} current={summary.type} onClose={() => setDialog(null)} />}
      {dialog === "delete" && summary && <DeleteArtifactDialog slug={slug} name={summary.name} onClose={() => setDialog(null)} />}
    </aside>
  );
}

function RenameDialog({ slug, name: current, onClose }: { slug: string; name: string; onClose: () => void }) {
  const { refresh } = useData();
  const toast = useToast();
  const [name, setName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.renameArtifact({ slug, name });
      await refresh();
      open(result.newSlug, true);
      toast.success(`Renamed. ${result.updatedFiles.length} file(s) updated.`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog title="Rename artifact" onClose={onClose}>
      <form onSubmit={submit} style={{ padding: 0 }}>
        <div className="field">
          <label htmlFor="rename-name">Name</label>
          <input id="rename-name" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <p className="muted">The slug changes with the name. Links to this artifact are updated everywhere.</p>
        {error && <p className="error-text">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            <X size={18} aria-hidden /> Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || name.trim() === "" || name.trim() === current}>
            <Check size={18} aria-hidden /> Rename
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function ChangeTypeDialog({ slug, current, onClose }: { slug: string; current: string; onClose: () => void }) {
  const { refresh, types } = useData();
  const toast = useToast();
  const [type, setType] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.changeArtifactType({ slug, type });
      await refresh();
      open(result.newSlug, true);
      toast.success(`Type changed. ${result.updatedFiles.length} file(s) updated.`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog title="Change type" onClose={onClose}>
      <form onSubmit={submit} style={{ padding: 0 }}>
        <div className="field">
          <label htmlFor="change-type">Type</label>
          <TypeSelect id="change-type" value={type} onChange={setType} />
        </div>
        <p className="muted">The slug starts with the type, so it changes too. Links to this artifact are updated everywhere.</p>
        {error && <p className="error-text">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            <X size={18} aria-hidden /> Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || type === current}>
            <ArrowRightLeft size={18} aria-hidden /> Change type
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
