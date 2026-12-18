import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { toKebabCase } from "../shared/kebab";
import { api, errorMessage } from "./api";
import { useData, type TagConfigEntry } from "./data";
import { TagChip, TypeBadge } from "./icons";
import { navigate } from "./route";
import { useToast } from "./toast";
import { ColorPicker, ConfirmDialog, Dialog, IconPicker } from "./ui";
import type { TagEffect } from "../shared/types";

const ALL_EFFECTS: { id: TagEffect; label: string; description: string }[] = [
  { id: "override-color", label: "Override color", description: "Replace type color with tag color on the node" },
  { id: "pulse", label: "Pulse", description: "Node pulses in its effective color" },
  { id: "dashed-edges", label: "Dashed edges", description: "Incoming/outgoing edges are dashed" },
  { id: "animated-edges", label: "Animated edges", description: "Dashes march — signals ongoing work" },
  { id: "dim", label: "Dim", description: "Node fades to low opacity" },
  { id: "outline-only", label: "Outline only", description: "Node background becomes transparent" },
];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const keyOf = (t: TagConfigEntry) => t.file.replace(/\.json$/, "");

export function TagsView({ selected }: { selected: string | null }) {
  const { tagConfigs, artifacts, loaded } = useData();
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of artifacts) {
      for (const tag of a.tags) {
        const key = tag.toLowerCase();
        map.set(key, (map.get(key) ?? 0) + 1);
      }
    }
    return map;
  }, [artifacts]);
  const current = tagConfigs.find((t) => keyOf(t) === selected);

  return (
    <>
      <section className="main" aria-label="Tags">
        <h1 className="sr-only">Tags</h1>
        {loaded && tagConfigs.length === 0 ? (
          <div className="empty">
            <h2>No tag configs yet</h2>
            <p>
              Tags are plain <code>#hashtags</code> in any artifact's markdown. You can optionally configure a tag here
              to give it a color, icon and visual effects on the graph.
            </p>
          </div>
        ) : (
          <ul className="list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {tagConfigs.map((t) => {
              const count = counts.get(t.name.toLowerCase()) ?? 0;
              return (
                <li key={t.file}>
                  <button
                    type="button"
                    className="row"
                    aria-current={current === t}
                    onClick={() => navigate({ view: "tags", id: keyOf(t) })}
                  >
                    {t.icon && t.color ? (
                      <TypeBadge color={t.color} icon={t.icon} size={32} />
                    ) : (
                      <TagChip name={t.name} color={t.color} />
                    )}
                    <span className="name">{t.name}</span>
                    <span className="count">{plural(count, "artifact")}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {current && <TagSidebar key={keyOf(current)} tag={current} />}
    </>
  );
}

function TagSidebar({ tag }: { tag: TagConfigEntry }) {
  const { refresh } = useData();
  const toast = useToast();
  const [color, setColor] = useState(tag.color ?? "");
  const [icon, setIcon] = useState(tag.icon ?? "");
  const [effects, setEffects] = useState<TagEffect[]>(tag.effects ?? []);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  const update = async (change: { color?: string; icon?: string; effects?: TagEffect[] }) => {
    setBusy(true);
    try {
      await api.updateTag({ name: tag.name, ...change });
      await refresh();
      toast.success("Tag updated.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleEffect = (effect: TagEffect) => {
    const next = effects.includes(effect) ? effects.filter((e) => e !== effect) : [...effects, effect];
    setEffects(next);
    void update({ effects: next });
  };

  const handleColorChange = (c: string) => {
    setColor(c);
    void update({ color: c });
  };

  const handleIconChange = (i: string) => {
    setIcon(i);
    void update({ icon: i });
  };

  const clearIcon = async () => {
    setIcon("");
    await update({ icon: "" });
  };

  const clearColor = async () => {
    setColor("");
    await update({ color: "" });
  };

  return (
    <aside className="sidebar" aria-label={`Tag ${tag.name}`}>
      <div className="sidebar-header">
        <TagChip name={tag.name} color={color || undefined} />
        <div className="title">
          <h2>#{tag.name}</h2>
          <div className="sub mono">{tag.file}</div>
        </div>
        <button
          type="button"
          className="btn ghost icon"
          aria-label="Close"
          title="Close"
          onClick={() => navigate({ view: "tags", id: null })}
        >
          <X size={18} aria-hidden />
        </button>
      </div>
      <div className="sidebar-body">
        <div className="field">
          <span className="label">
            Color <span className="muted" style={{ fontWeight: 400 }}>(optional)</span>
          </span>
          <ColorPicker value={color || "blue-500"} onChange={handleColorChange} />
          {color && (
            <button type="button" className="btn ghost" style={{ marginTop: 4 }} onClick={() => void clearColor()} disabled={busy}>
              Clear color
            </button>
          )}
        </div>
        <div className="field">
          <span className="label">
            Icon <span className="muted" style={{ fontWeight: 400 }}>(optional)</span>
          </span>
          <IconPicker value={icon || "Tag"} onChange={handleIconChange} />
          {icon && (
            <button type="button" className="btn ghost" style={{ marginTop: 4 }} onClick={() => void clearIcon()} disabled={busy}>
              Clear icon
            </button>
          )}
        </div>
        <div className="field">
          <span className="label">Graph effects</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {ALL_EFFECTS.map((e) => (
              <label key={e.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={effects.includes(e.id)}
                  onChange={() => toggleEffect(e.id)}
                  disabled={busy}
                  style={{ marginTop: 2, flexShrink: 0 }}
                />
                <span>
                  <span style={{ fontWeight: 500 }}>{e.label}</span>
                  <span className="muted" style={{ display: "block", fontSize: 12 }}>{e.description}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      </div>
      <div className="sidebar-footer">
        <button type="button" className="btn danger" onClick={() => setDeleting(true)}>
          <Trash2 size={16} aria-hidden /> Delete tag config
        </button>
      </div>
      {deleting && <DeleteTagDialog tag={tag} onClose={() => setDeleting(false)} />}
    </aside>
  );
}

function DeleteTagDialog({ tag, onClose }: { tag: TagConfigEntry; onClose: () => void }) {
  const { refresh } = useData();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      await api.deleteTag({ name: tag.name });
      await refresh();
      navigate({ view: "tags", id: null }, { replace: true });
      toast.success(`Deleted tag config for #${tag.name}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title={`Delete tag config for "#${tag.name}"?`}
      confirmLabel="Delete config"
      danger
      busy={busy}
      onConfirm={() => void confirm()}
      onClose={onClose}
    >
      {error && <p className="error-text">{error}</p>}
      <p>
        This removes the color, icon and effects configuration for <strong>#{tag.name}</strong>. Artifacts that use
        this tag keep it in their markdown — only the visual config is deleted.
      </p>
    </ConfirmDialog>
  );
}

export function NewTagDialog({ onClose }: { onClose: () => void }) {
  const { refresh } = useData();
  const toast = useToast();
  const [name, setName] = useState("");
  const [color, setColor] = useState("");
  const [icon, setIcon] = useState("");
  const [effects, setEffects] = useState<TagEffect[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggleEffect = (effect: TagEffect) => {
    setEffects((prev) => prev.includes(effect) ? prev.filter((e) => e !== effect) : [...prev, effect]);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api.addTag({
        name: name.trim(),
        ...(color ? { color } : {}),
        ...(icon ? { icon } : {}),
        ...(effects.length > 0 ? { effects } : {}),
      });
      await refresh();
      navigate({ view: "tags", id: created.file.replace(/\.json$/, "") });
      toast.success(`Created tag config for #${created.name}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog title="New tag config" onClose={onClose}>
      <form onSubmit={submit} style={{ padding: 0 }}>
        <div className="field">
          <label htmlFor="new-tag-name">Tag name</label>
          <input
            id="new-tag-name"
            className="input"
            autoFocus
            placeholder="e.g. HotSpot"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <p className="muted" style={{ margin: "4px 0 0", fontSize: 12 }}>
            Must match the <code>#hashtag</code> you use in your markdown (letters, digits, underscores).
          </p>
        </div>
        <div className="field">
          <span className="label">Color <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></span>
          <ColorPicker value={color || "blue-500"} onChange={setColor} />
        </div>
        <div className="field">
          <span className="label">Icon <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></span>
          <IconPicker value={icon || "Tag"} onChange={setIcon} />
        </div>
        <div className="field">
          <span className="label">Graph effects</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {ALL_EFFECTS.map((e) => (
              <label key={e.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={effects.includes(e.id)}
                  onChange={() => toggleEffect(e.id)}
                  style={{ marginTop: 2, flexShrink: 0 }}
                />
                <span>
                  <span style={{ fontWeight: 500 }}>{e.label}</span>
                  <span className="muted" style={{ display: "block", fontSize: 12 }}>{e.description}</span>
                </span>
              </label>
            ))}
          </div>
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
