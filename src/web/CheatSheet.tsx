import { useEffect } from "react";
import { X } from "lucide-react";

interface ShortcutRow {
  keys: string[];
  label: string;
}

interface Section {
  title: string;
  content: React.ReactNode;
}

function Kbd({ children }: { children: string }) {
  return <kbd className="cs-kbd">{children}</kbd>;
}

function ShortcutTable({ rows }: { rows: ShortcutRow[] }) {
  return (
    <table className="cs-shortcuts">
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}>
            <td className="cs-keys">
              {row.keys.map((k, i) => (
                <span key={k}>
                  {i > 0 && <span className="cs-sep"> / </span>}
                  <Kbd>{k}</Kbd>
                </span>
              ))}
            </td>
            <td className="cs-desc">{row.label}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const SECTIONS: Section[] = [
  {
    title: "Artifacts & types",
    content: (
      <>
        <p>
          An <strong>artifact</strong> is any piece of your system you want to track — a service, a database table, a
          user story, a decision. Each artifact has a <strong>name</strong>, a <strong>type</strong>, a unique{" "}
          <strong>slug</strong> (derived from the type and name), and a free-form <strong>Markdown body</strong>.
        </p>
        <p>
          An <strong>artifact type</strong> gives artifacts an icon, a color, and an optional category. Create your
          types first (the <em>Shapes</em> view), then add artifacts of those types.
        </p>
        <p>
          Artifact files are stored as <code>{"<slug>.v<n>.md"}</code> with a YAML frontmatter block. All versions of
          an artifact live alongside each other; only the highest version is shown.
        </p>
      </>
    ),
  },
  {
    title: "Tagging",
    content: (
      <>
        <p>
          Write <code>#HashtagName</code> anywhere in an artifact's Markdown body to tag it. Tags are plain words —
          no configuration needed. Click any tag badge to search for all artifacts that share it.
        </p>
        <p>
          Optionally configure a tag in the <em>Tags</em> view to give it a <strong>color</strong>, an{" "}
          <strong>icon</strong>, and one or more <strong>visual effects</strong> that appear on the graph:
        </p>
        <ul className="cs-list">
          <li><strong>Override color</strong> — replaces the type color on the node with the tag's color.</li>
          <li><strong>Pulse</strong> — node background pulses; useful for open issues.</li>
          <li><strong>Dashed edges</strong> — incoming and outgoing edges become dashed.</li>
          <li><strong>Animated edges</strong> — dashes march; signals work-in-progress.</li>
          <li><strong>Dim</strong> — node fades to low opacity; suitable for deprecated artifacts.</li>
          <li><strong>Outline only</strong> — node background becomes transparent; for placeholders.</li>
        </ul>
      </>
    ),
  },
  {
    title: "Linking artifacts",
    content: (
      <>
        <p>
          Create relationships between artifacts by writing Markdown links in the body. The target is an artifact's
          slug:
        </p>
        <pre className="cs-pre"><code>{`[optional label](/artifacts/other-artifact-slug)`}</code></pre>
        <p>
          While editing, type <Kbd>/</Kbd> followed by an artifact name to trigger the autocomplete. Select an entry
          with <Kbd>↑</Kbd> <Kbd>↓</Kbd> and confirm with <Kbd>Enter</Kbd>. You can also create a new artifact
          inline from the autocomplete.
        </p>
        <p>
          The <strong>link title</strong> becomes the <strong>edge label</strong> on the graph:
        </p>
        <pre className="cs-pre"><code>{`[text](/artifacts/slug "edge label")`}</code></pre>
        <p>
          Links are <strong>directional</strong>: an artifact that contains the link has an{" "}
          <strong>outgoing</strong> relationship; the linked artifact sees it as <strong>incoming</strong>. The graph
          shows the focused artifact in the center, incoming neighbors on the left, outgoing on the right.
        </p>
        <p>
          You can force a link direction in the{" "}
          <strong>link title</strong>:
        </p>
        <pre className="cs-pre"><code>{`[text](/artifacts/slug "<- edge label")`}</code></pre>
        <p>
          The artifact containing the link will now see an{" "}
          <strong>incoming</strong> relationship with the linked artifact,
          and vice versa.
        </p>
      </>
    ),
  },
  {
    title: "Keyboard shortcuts",
    content: (
      <>
        <p className="cs-shortcut-group-label">Graph navigation</p>
        <ShortcutTable
          rows={[
            { keys: ["←", "→", "↑", "↓"], label: "Move cursor between artifact nodes" },
            { keys: ["Enter"], label: "Navigate to the selected neighbor" },
            { keys: ["Ctrl+D", "⌘D"], label: "Open sidebar / navigate to selected neighbor" },
          ]}
        />
        <p className="cs-shortcut-group-label">Artifacts</p>
        <ShortcutTable
          rows={[
            { keys: ["Ctrl+F", "⌘F"], label: "Focus the artifact search box" },
            { keys: ["Alt+N"], label: "New artifact" },
            { keys: ["Ctrl+E", "⌘E"], label: "Edit focused artifact (rename / change type)" },
            { keys: ["Delete", "Backspace"], label: "Delete focused artifact" },
          ]}
        />
        <p className="cs-shortcut-group-label">Stories</p>
        <ShortcutTable
          rows={[
            { keys: ["Alt+C"], label: "Copy the focused step's description" },
            { keys: ["Alt+V"], label: "Replace the selected step's description with the copied one" },
          ]}
        />
        <p className="cs-shortcut-group-label">Editor</p>
        <ShortcutTable
          rows={[
            { keys: ["Ctrl+S", "⌘S"], label: "Save markdown" },
            { keys: ["/"], label: "Trigger artifact link autocomplete" },
            { keys: ["Escape"], label: "Return focus to the graph" },
          ]}
        />
        <p className="cs-shortcut-group-label">General</p>
        <ShortcutTable
          rows={[
            { keys: ["Ctrl+K", "⌘K"], label: "Open quick actions & search palette" },
            { keys: ["?"], label: "Open / close this cheat sheet" },
            { keys: ["Escape"], label: "Close this cheat sheet" },
          ]}
        />
      </>
    ),
  },
];

export function CheatSheet({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "?") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="cs-overlay" role="dialog" aria-label="Cheat sheet" aria-modal="true">
      <div className="cs-inner">
        <div className="cs-topbar">
          <h2 className="cs-heading">Cheat Sheet</h2>
          <button type="button" className="btn ghost icon" aria-label="Close cheat sheet" onClick={onClose}>
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="cs-grid">
          {SECTIONS.map((s) => (
            <section key={s.title} className="cs-section">
              <h3 className="cs-section-title">{s.title}</h3>
              <div className="cs-section-body">{s.content}</div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
