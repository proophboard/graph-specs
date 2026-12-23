import { useEffect, useRef, useState } from "react";
import { Command, HelpCircle, Laptop, Moon, Palette, Plus, Sun, Wifi, WifiOff, X } from "lucide-react";
import { ArtifactSearch, type ArtifactSearchHandle } from "./ArtifactSearch";
import { CheatSheet } from "./CheatSheet";
import { CommandPalette, type QuickActionId } from "./CommandPalette";
import { NewArtifactDialog } from "./NewArtifactDialog";
import { useData } from "./data";
import { recordRecent } from "./recent";
import { navigate, useRoute } from "./route";
import { useTheme, type ThemeChoice } from "./theme";
import { NewTypeDialog } from "./TypesView";
import { NewTagDialog } from "./TagsView";
import { NewStoryDialog } from "./StoriesView";
import { useStoriesSearch } from "./storiesSearch";
import { MenuButton, MenuItem } from "./ui";

const THEMES: { id: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Laptop },
];

/** Search and create actions of the current view. Everything view specific lives here, so views have no header. */
function ViewActions({ onCreate, searchRef }: {
  onCreate: (what: "artifact" | "type" | "tag") => void;
  searchRef: React.RefObject<ArtifactSearchHandle | null>;
}) {
  const route = useRoute();
  const { types } = useData();
  const { search, setSearch, setCreating: setStoriesCreating } = useStoriesSearch();

  if (route.view === "stories" && !route.id) {
    return (
      <>
        <div className="search-wrap topbar-search-wrap">
          <input
            className="input"
            type="search"
            placeholder="Search stories…"
            aria-label="Search stories"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button type="button" className="btn ghost icon" onClick={() => setSearch("")} title="Clear search" aria-label="Clear search">
              <X size={16} />
            </button>
          )}
        </div>
        <span className="spacer" />
        <button type="button" className="btn primary" onClick={() => setStoriesCreating(true)}>
          <Plus size={18} aria-hidden /> New story
        </button>
      </>
    );
  }
  if (route.view === "types") {
    return (
      <>
        <span className="spacer" />
        <button type="button" className="btn primary" onClick={() => onCreate("type")}>
          <Plus size={18} aria-hidden /> New type
        </button>
      </>
    );
  }
  if (route.view === "tags") {
    return (
      <>
        <span className="spacer" />
        <button type="button" className="btn primary" onClick={() => onCreate("tag")}>
          <Plus size={18} aria-hidden /> New tag
        </button>
      </>
    );
  }
  return (
    <>
      <ArtifactSearch ref={searchRef} onPick={(slug) => navigate({ view: "artifacts", id: slug })} />
      <span className="spacer" />
      <button
        type="button"
        className="btn primary"
        onClick={() => onCreate("artifact")}
        disabled={types.length === 0}
        title={types.length === 0 ? "Create an artifact type first" : undefined}
      >
        <Plus size={18} aria-hidden /> New artifact
      </button>
    </>
  );
}

export function Topbar() {
  const route = useRoute();
  const { bySlug, stories, loaded, wsStatus } = useData();
  const { choice, setChoice } = useTheme();
  const [creating, setCreating] = useState<"artifact" | "type" | "tag" | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [showCheatSheet, setShowCheatSheet] = useState(false);
  const searchRef = useRef<ArtifactSearchHandle>(null);
  const { creating: storiesCreating, setCreating: setStoriesCreating } = useStoriesSearch();

  useEffect(() => {
    if (!loaded || !route.id) return;
    if (route.view === "artifacts" && bySlug.has(route.id)) {
      recordRecent({ kind: "artifact", id: route.id });
    } else if (route.view === "stories" && stories.some((s) => s.id === route.id)) {
      recordRecent({ kind: "story", id: route.id });
    }
  }, [loaded, route, bySlug, stories]);

  const handleQuickAction = (action: QuickActionId) => {
    if (action === "story") setStoriesCreating(true);
    else setCreating(action);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      if (active?.closest?.(".md-editor")) return;

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        // Don't stack the command palette over another open modal dialog.
        const openDialog = document.querySelector("dialog[open]");
        if (openDialog && !openDialog.classList.contains("cmd-palette")) return;
        e.preventDefault();
        setShowCheatSheet(false);
        setPaletteOpen((v) => !v);
        return;
      }

      const tag = active?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (!(e.ctrlKey || e.metaKey) && e.key === "?") {
        e.preventDefault();
        setShowCheatSheet((v) => !v);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.key !== "f") return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <h1 style={{ margin: 0, fontSize: "inherit", fontWeight: 400 }}>
            <strong>prooph</strong> board
          </h1>
          <img src="/logo-icon.png" alt="" />
          <span className="product" style={{ fontFamily: "Geist Sans, sans-serif", fontWeight: 700 }}>GDD</span>
        </div>
        <div className="top-context">
          <ViewActions onCreate={setCreating} searchRef={searchRef} />
        </div>
        <nav className="top-menu" aria-label="Top menu">
          <button
            type="button"
            className="btn ghost icon"
            aria-label="Quick actions"
            title="Quick actions (Ctrl+K)"
            onClick={() => {
              setShowCheatSheet(false);
              setPaletteOpen(true);
            }}
          >
            <Command size={19} aria-hidden />
          </button>
          <div
            className={`ws-status ${wsStatus}`}
            title={`Live update: ${
              wsStatus === "connected" ? "Connected" : wsStatus === "reconnecting" ? "Reconnecting..." : "Disconnected"
            }`}
          >
            {wsStatus === "connected" ? <Wifi size={18} /> : <WifiOff size={18} />}
          </div>
          <MenuButton label="Theme settings" icon={<Palette size={20} aria-hidden />}>
            {(close) => (
              <>
                <div className="heading">Theme</div>
                {THEMES.map(({ id, label, icon: Icon }) => (
                  <MenuItem
                    key={id}
                    icon={<Icon size={18} aria-hidden />}
                    label={label}
                    checked={choice === id}
                    onSelect={() => {
                      setChoice(id);
                      close();
                    }}
                  />
                ))}
              </>
            )}
          </MenuButton>
          <button
            type="button"
            className="btn ghost icon"
            aria-label="Cheat sheet"
            title="Cheat sheet (?)"
            onClick={() => setShowCheatSheet((v) => !v)}
          >
            <HelpCircle size={20} aria-hidden />
          </button>
        </nav>
        {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} onAction={handleQuickAction} />}
        {creating === "artifact" && <NewArtifactDialog onClose={() => setCreating(null)} />}
        {creating === "type" && <NewTypeDialog onClose={() => setCreating(null)} />}
        {creating === "tag" && <NewTagDialog onClose={() => setCreating(null)} />}
        {storiesCreating && <NewStoryDialog onClose={() => setStoriesCreating(false)} onCreate={(id) => { setStoriesCreating(false); navigate({ view: "stories", id }); }} />}
      </header>
      {showCheatSheet && <CheatSheet onClose={() => setShowCheatSheet(false)} />}
    </>
  );
}
