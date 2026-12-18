import { useEffect, useRef, useState } from "react";
import { Laptop, Moon, Palette, Plus, Sun } from "lucide-react";
import { ArtifactSearch, type ArtifactSearchHandle } from "./ArtifactSearch";
import { NewArtifactDialog } from "./NewArtifactDialog";
import { useData } from "./data";
import { navigate, useRoute } from "./route";
import { useTheme, type ThemeChoice } from "./theme";
import { NewTypeDialog } from "./TypesView";
import { NewTagDialog } from "./TagsView";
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
  const { choice, setChoice } = useTheme();
  const [creating, setCreating] = useState<"artifact" | "type" | "tag" | null>(null);
  const searchRef = useRef<ArtifactSearchHandle>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key !== "f") return;
      const active = document.activeElement as HTMLElement | null;
      if (active?.closest?.(".md-editor")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <header className="topbar">
      <div className="brand">
        <h1 style={{ margin: 0, fontSize: "inherit", fontWeight: 400 }}>
          <strong>prooph</strong> board
        </h1>
        <img src="/logo-icon.png" alt="" />
        <span className="product">graph-specs</span>
      </div>
      <div className="top-context">
        <ViewActions onCreate={setCreating} searchRef={searchRef} />
      </div>
      <nav className="top-menu" aria-label="Top menu">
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
      </nav>
      {creating === "artifact" && <NewArtifactDialog onClose={() => setCreating(null)} />}
      {creating === "type" && <NewTypeDialog onClose={() => setCreating(null)} />}
      {creating === "tag" && <NewTagDialog onClose={() => setCreating(null)} />}
    </header>
  );
}
