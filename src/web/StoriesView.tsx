import { useMemo, useState, type FormEvent } from "react";
import { BookOpen, Plus, X } from "lucide-react";
import type { StorySummary } from "../shared/types";
import { api, errorMessage } from "./api";
import { useData } from "./data";
import { navigate } from "./route";
import { useStoriesSearch } from "./storiesSearch";
import { useToast } from "./toast";
import { Dialog } from "./ui";

/** Group stories by category for display. */
function groupByCategory(stories: StorySummary[]): { category: string; items: StorySummary[] }[] {
  const map = new Map<string, StorySummary[]>();
  for (const s of stories) {
    const group = map.get(s.category) ?? [];
    group.push(s);
    map.set(s.category, group);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, items]) => ({ category, items }));
}

export function StoriesView({ selected }: { selected: string | null }) {
  const { stories, loaded } = useData();
  const { search, setCreating } = useStoriesSearch();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stories;
    return stories.filter((s) => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q));
  }, [stories, search]);

  const groups = useMemo(() => groupByCategory(filtered), [filtered]);

  return (
    <section className="main story-list-main" aria-label="Stories">
      <h1 className="sr-only">Stories</h1>

      {loaded && stories.length === 0 ? (
        <div className="empty">
          <BookOpen size={40} className="empty-icon" aria-hidden />
          <h2>No stories yet</h2>
          <p>Stories let you trace a path through your artifact graph step by step.</p>
          <button type="button" className="btn primary" onClick={() => setCreating(true)}>
            <Plus size={18} aria-hidden /> New story
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <p>No stories match "{search}".</p>
        </div>
      ) : (
        <div className="list">
          {groups.map(({ category, items }) => (
            <div key={category} className="type-group">
              <div className="type-group-label">{category}</div>
              <ul className="type-group-items">
                {items.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      className="row"
                      aria-current={selected === s.id ? "page" : undefined}
                      onClick={() => navigate({ view: "stories", id: s.id })}
                    >
                      <BookOpen size={18} className="story-row-icon" aria-hidden />
                      <span className="name">{s.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function NewStoryDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (id: string) => void }) {
  const { refresh } = useData();
  const toast = useToast();
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !category.trim()) return;
    setBusy(true);
    try {
      const result = await api.addStory({ name: name.trim(), category: category.trim() });
      await refresh();
      onCreate(result.id);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog title="New story" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="field">
          <label className="label" htmlFor="new-story-name">Name</label>
          <input
            id="new-story-name"
            className="input"
            type="text"
            placeholder="e.g. Place Order"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            required
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="new-story-category">Category</label>
          <input
            id="new-story-category"
            className="input"
            type="text"
            placeholder="e.g. Checkout Flow"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            required
          />
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            <X size={18} aria-hidden /> Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || !name.trim() || !category.trim()}>
            <Plus size={18} aria-hidden /> Create
          </button>
        </div>
      </form>
    </Dialog>
  );
}
