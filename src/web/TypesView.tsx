import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import type { DeleteArtifactTypeResult } from "../shared/types";
import { toKebabCase } from "../shared/kebab";
import { api, ApiError, errorMessage } from "./api";
import { useData, type TypeEntry } from "./data";
import { TypeBadge } from "./icons";
import { navigate } from "./route";
import { useToast } from "./toast";
import { ColorPicker, ConfirmDialog, Dialog, IconPicker } from "./ui";
import type { MarkdownEditorHandle } from "./MarkdownEditor";

const MarkdownEditor = lazy(() => import("./MarkdownEditor"));

const plural = (n: number) => `${n} artifact${n === 1 ? "" : "s"}`;
const keyOf = (t: TypeEntry) => t.file.replace(/\.json$/, "");

export function TypesView({ selected }: { selected: string | null }) {
  const { types, artifacts, loaded } = useData();
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of artifacts) map.set(toKebabCase(a.type), (map.get(toKebabCase(a.type)) ?? 0) + 1);
    return map;
  }, [artifacts]);
  const current = types.find((t) => keyOf(t) === selected);

  const groups = useMemo(() => groupByCategory(types), [types]);

  return (
    <>
      <section className="main" aria-label="Artifact types">
        <h1 className="sr-only">Artifact types</h1>
        {loaded && types.length === 0 ? (
          <div className="empty">
            <h2>No artifact types yet</h2>
            <p>Types give artifacts an icon and a color. Create one to start adding artifacts.</p>
          </div>
        ) : (
          <div className="list">
            {groups.map(({ category, items }) => (
              <div key={category} className="type-group">
                <div className="type-group-label">{category}</div>
                <ul className="type-group-items">
                  {items.map((t) => (
                    <li key={t.file}>
                      <button
                        type="button"
                        className="row"
                        aria-current={current === t}
                        onClick={() => navigate({ view: "types", id: keyOf(t) })}
                      >
                        <TypeBadge color={t.color} icon={t.icon} />
                        <span className="name">{t.name}</span>
                        <span className="count">{plural(counts.get(keyOf(t)) ?? 0)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
      {current && <TypeSidebar key={keyOf(current)} type={current} count={counts.get(keyOf(current)) ?? 0} />}
    </>
  );
}

function groupByCategory(types: TypeEntry[]): { category: string; items: TypeEntry[] }[] {
  const MISC = "Misc";
  const order: string[] = [];
  const map = new Map<string, TypeEntry[]>();
  for (const t of types) {
    const cat = t.category ?? MISC;
    if (!map.has(cat)) { map.set(cat, []); order.push(cat); }
    map.get(cat)!.push(t);
  }
  if (order.includes(MISC) && order[order.length - 1] !== MISC) {
    order.splice(order.indexOf(MISC), 1);
    order.push(MISC);
  }
  return order.map((cat) => ({ category: cat, items: map.get(cat)! }));
}

function TypeSidebar({ type, count }: { type: TypeEntry; count: number }) {
  const { refresh } = useData();
  const toast = useToast();
  const [tab, setTab] = useState<"details" | "template">("details");
  const [name, setName] = useState(type.name);
  const [category, setCategory] = useState(type.category ?? "");
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const update = async (change: { color?: string; icon?: string }) => {
    try {
      await api.updateArtifactType({ name: type.name, ...change });
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setCategoryError(null);
    try {
      await api.updateArtifactType({ name: type.name, category: category.trim() });
      await refresh();
      toast.success("Category updated.");
    } catch (err) {
      setCategoryError(errorMessage(err));
    }
  };

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setRenameError(null);
    try {
      const result = await api.renameArtifactType({ name: type.name, newName: name });
      await refresh();
      navigate({ view: "types", id: result.newType }, { replace: true });
      toast.success(
        result.movedArtifacts.length > 0
          ? `Renamed. ${result.movedArtifacts.length} artifact slug(s) changed and links were updated.`
          : "Renamed.",
      );
    } catch (err) {
      setRenameError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="sidebar" aria-label={`Type ${type.name}`}>
      <div className="sidebar-header">
        <TypeBadge color={type.color} icon={type.icon} size={40} />
        <div className="title">
          <h2>{type.name}</h2>
          <div className="sub">
            {plural(count)} · <span className="mono">{type.file}</span>
          </div>
        </div>
        <button
          type="button"
          className="btn ghost icon"
          aria-label="Close"
          title="Close"
          onClick={() => navigate({ view: "types", id: null })}
        >
          <X size={18} aria-hidden />
        </button>
      </div>

      {/* Tab bar */}
      <div className="sidebar-tabs" role="tablist">
        <button
          role="tab"
          type="button"
          className={`sidebar-tab${tab === "details" ? " active" : ""}`}
          aria-selected={tab === "details"}
          onClick={() => setTab("details")}
        >
          Details
        </button>
        <button
          role="tab"
          type="button"
          className={`sidebar-tab${tab === "template" ? " active" : ""}`}
          aria-selected={tab === "template"}
          onClick={() => setTab("template")}
        >
          Template
        </button>
      </div>

      {tab === "details" && (
        <div className="sidebar-body">
          <form className="field" onSubmit={rename}>
            <label htmlFor="type-name">Name</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input id="type-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
              <button type="submit" className="btn" disabled={busy || name.trim() === "" || name.trim() === type.name}>
                <Pencil size={16} aria-hidden /> Rename
              </button>
            </div>
            {renameError && <p className="error-text">{renameError}</p>}
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              Renaming also renames the slugs of this type's artifacts and updates all links to them.
            </p>
          </form>
          <form className="field" onSubmit={saveCategory}>
            <label htmlFor="type-category" className="label">Category <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                id="type-category"
                className="input"
                placeholder="e.g. Backend, UI, Information Flow"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
              <button
                type="submit"
                className="btn"
                disabled={category.trim() === (type.category ?? "")}
              >
                Save
              </button>
            </div>
            {categoryError && <p className="error-text">{categoryError}</p>}
          </form>
          <div className="field">
            <span className="label">Color</span>
            <ColorPicker value={type.color} onChange={(color) => void update({ color })} />
          </div>
          <div className="field">
            <span className="label">Icon</span>
            <IconPicker value={type.icon} onChange={(icon) => void update({ icon })} />
          </div>
        </div>
      )}

      {tab === "template" && <TemplateTab type={type} />}

      <div className="sidebar-footer">
        <button type="button" className="btn danger" onClick={() => setDeleting(true)}>
          <Trash2 size={16} aria-hidden /> Delete type
        </button>
      </div>
      {deleting && <DeleteTypeDialog type={type} onClose={() => setDeleting(false)} />}
    </aside>
  );
}

// ── TemplateTab ───────────────────────────────────────────────────────────────

function TemplateTab({ type }: { type: TypeEntry }) {
  const toast = useToast();
  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const [loading, setLoading] = useState(true);
  const [initialContent, setInitialContent] = useState("");
  const [hasTemplate, setHasTemplate] = useState(false);
  const [replacement, setReplacement] = useState({ n: 0, text: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load the existing template (if any) on mount.
  useEffect(() => {
    setLoading(true);
    api
      .getArtifactTypeTemplate(type.name)
      .then((t) => {
        setInitialContent(t.content);
        setHasTemplate(true);
      })
      .catch((err) => {
        // 404 means no template yet — start with an empty editor.
        if (err instanceof ApiError && err.status === 404) {
          setInitialContent("");
          setHasTemplate(false);
        } else {
          toast.error(errorMessage(err));
        }
      })
      .finally(() => setLoading(false));
  }, [type.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const content = editorRef.current?.getEditor()?.getValue() ?? "";
    setBusy(true);
    setError(null);
    try {
      await api.setArtifactTypeTemplate({ name: type.name, content });
      setHasTemplate(true);
      toast.success("Template saved.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteArtifactTypeTemplate({ name: type.name });
      setHasTemplate(false);
      setInitialContent("");
      setReplacement((r) => ({ n: r.n + 1, text: "" }));
      toast.success("Template removed.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sidebar-body template-tab">
      <p className="muted" style={{ margin: "0 0 8px", fontSize: 12 }}>
        New artifacts of this type will be pre-filled with this template.{" "}
        Use <code>%% placeholder %%</code> for fields to fill in.
      </p>
      {error && <p className="error-text" style={{ margin: "0 0 8px" }}>{error}</p>}
      {loading ? (
        <p className="muted">Loading…</p>
      ) : (
        <Suspense fallback={<p className="muted">Loading editor…</p>}>
          <MarkdownEditor
            ref={editorRef}
            initialValue={initialContent}
            replacement={replacement}
            onChange={() => undefined}
            onSave={() => void save()}
          />
        </Suspense>
      )}
      <div className="template-tab-actions">
        {hasTemplate && (
          <button type="button" className="btn danger" disabled={busy} onClick={() => void remove()}>
            <Trash2 size={15} aria-hidden /> Remove template
          </button>
        )}
        <button type="button" className="btn primary" disabled={busy || loading} onClick={() => void save()}>
          Save template
        </button>
      </div>
    </div>
  );
}

function DeleteTypeDialog({ type, onClose }: { type: TypeEntry; onClose: () => void }) {
  const { refresh } = useData();
  const toast = useToast();
  const [check, setCheck] = useState<DeleteArtifactTypeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.deleteArtifactType({ name: type.name, dryRun: true }).then(setCheck, (e) => setError(errorMessage(e)));
  }, [type.name]);

  const confirm = async () => {
    setBusy(true);
    try {
      await api.deleteArtifactType({ name: type.name });
      await refresh();
      navigate({ view: "types", id: null }, { replace: true });
      toast.success(`Deleted type ${type.name}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={`Delete type "${type.name}"?`}
      confirmLabel="Delete type"
      danger
      blocked={!check?.deletable}
      busy={busy}
      onConfirm={() => void confirm()}
      onClose={onClose}
    >
      {error && <p className="error-text">{error}</p>}
      {!check && !error && <p className="muted">Checking…</p>}
      {check?.deletable && <p>No artifact uses this type. The type file is removed, which can only be undone with git.</p>}
      {check && !check.deletable && (
        <>
          <p>This type is used by {check.artifacts.length} artifact(s) and cannot be deleted. Delete these artifacts or change their type first:</p>
          <ul className="blockers mono">
            {check.artifacts.map((slug) => (
              <li key={slug}>
                <a href={`#/artifacts/${encodeURIComponent(slug)}`}>{slug}</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </ConfirmDialog>
  );
}

export function NewTypeDialog({ onClose }: { onClose: () => void }) {
  const { refresh } = useData();
  const toast = useToast();
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [color, setColor] = useState("blue-1");
  const [icon, setIcon] = useState("Box");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api.addArtifactType({ name, category: category.trim() || undefined, color, icon });
      await refresh();
      navigate({ view: "types", id: created.file.replace(/\.json$/, "") });
      toast.success(`Created type ${created.name}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog title="New artifact type" onClose={onClose}>
      <form onSubmit={submit} style={{ padding: 0 }}>
        <div className="field">
          <label htmlFor="new-type-name">Name</label>
          <input id="new-type-name" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="new-type-category" className="label">Category <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
          <input
            id="new-type-category"
            className="input"
            placeholder="e.g. Backend, UI, Information Flow"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        </div>
        <div className="field">
          <span className="label">Color</span>
          <ColorPicker value={color} onChange={setColor} />
        </div>
        <div className="field">
          <span className="label">Icon</span>
          <IconPicker value={icon} onChange={setIcon} />
        </div>
        {error && <p className="error-text">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            <X size={18} aria-hidden /> Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || name.trim() === ""}>
            <Plus size={18} aria-hidden /> Create
          </button>
        </div>
      </form>
    </Dialog>
  );
}
