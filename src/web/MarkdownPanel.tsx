import { createElement, forwardRef, lazy, Suspense, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type MouseEvent } from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Pencil, Save } from "lucide-react";
import { api, errorMessage } from "./api";
import { TagChip } from "./icons";
import { useToast } from "./toast";
import { navigate } from "./route";
import type { TagConfigEntry } from "./data";

const MarkdownEditor = lazy(() => import("./MarkdownEditor"));

const AUTOSAVE_MS = 800;
/** The server trims trailing whitespace, so compare without it. */
const norm = (text: string) => text.replace(/\s+$/, "");
const ARTIFACT_HREF = /^\/artifacts\/([^/?#\s]+)$/;

const BLOCKS = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre", "blockquote", "table", "tr"] as const;

/**
 * Block elements get the source line they start at (from the markdown AST), so a double-click in the rendered
 * view can open the editor on exactly that line.
 */
function lineAwareComponents(): Components {
  const components: Record<string, unknown> = {};
  for (const tag of BLOCKS) {
    components[tag] = ({ node, ...props }: Record<string, unknown> & ExtraProps) =>
      createElement(tag, { ...props, "data-line": node?.position?.start.line });
  }
  return components as Components;
}

/** Line of the markdown source that belongs to the clicked element: nearest block with a known position. */
export function lineOfClick(target: EventTarget | null, root: HTMLElement): number {
  let el = target instanceof Element ? target : null;
  while (el && el !== root) {
    const line = Number(el.getAttribute("data-line"));
    if (line > 0) return line;
    el = el.parentElement;
  }
  return 1;
}

export interface MarkdownPanelHandle {
  /** Start editing (focus the Monaco editor). */
  startEditing: () => void;
  /** True while the editor is mounted. */
  isEditing: () => boolean;
  /** Move focus to the Edit button (for keyboard return after Ctrl+D). */
  focusEditButton: () => void;
}

interface Props {
  slug: string;
  /** Markdown body as stored on disk. */
  content: string;
  /** Tags extracted from the artifact's markdown body. */
  tags: string[];
  /** Looks up a tag config by name (case-insensitive). */
  tagConfigFor: (name: string) => TagConfigEntry | undefined;
  /** Called after content was saved. */
  onSaved: () => void;
  /** Link target of the form /artifacts/<slug>. */
  onOpenArtifact: (slug: string) => void;
  isKnown: (slug: string) => boolean;
}

/**
 * Markdown view and editor of one artifact. View mode renders the markdown; double-click (on the line you clicked)
 * or the Edit button switches to Monaco. Changes are saved automatically while typing; Save (or Ctrl+S) saves
 * right away and returns to the view. Mount one per artifact (key by slug): leaving flushes unsaved changes.
 */
export const MarkdownPanel = forwardRef<MarkdownPanelHandle, Props>(function MarkdownPanel(
  { slug, content, tags, tagConfigFor, onSaved, onOpenArtifact, isKnown }: Props,
  ref: React.ForwardedRef<MarkdownPanelHandle>,
) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [startLine, setStartLine] = useState(1);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [diskChanged, setDiskChanged] = useState(false);
  const [replacement, setReplacement] = useState({ n: 0, text: "" });

  const editButtonRef = useRef<HTMLButtonElement>(null);
  const draft = useRef(content);
  const onDisk = useRef(norm(content)); // what we know to be stored
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const callbacks = useRef({ onSaved, toast });
  callbacks.current = { onSaved, toast };

  const save = useCallback(
    (text: string) => {
      chain.current = chain.current.then(async () => {
        if (norm(text) === onDisk.current) return;
        setStatus("saving");
        try {
          await api.changeArtifactMarkdown({ slug, content: text });
          onDisk.current = norm(text);
          setStatus("saved");
          callbacks.current.onSaved();
        } catch (err) {
          setStatus("error");
          callbacks.current.toast.error(`Could not save: ${errorMessage(err)}`);
        }
      });
      return chain.current;
    },
    [slug],
  );

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    return save(draft.current);
  }, [save]);

  // Leaving the artifact (or the page) must not lose the last keystrokes.
  useEffect(() => {
    const onHide = () => void flush();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      void flush();
    };
  }, [flush]);

  // Content from the server: show it, unless we are editing and it is not an echo of our own save.
  useEffect(() => {
    if (!editing) {
      draft.current = content;
      onDisk.current = norm(content);
      setDiskChanged(false);
    } else if (norm(content) !== onDisk.current && norm(content) !== norm(draft.current)) {
      setDiskChanged(true);
    }
  }, [content, editing]);

  const onChange = (text: string) => {
    draft.current = text;
    setStatus("idle");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(draft.current), AUTOSAVE_MS);
  };

  const startEditing = (line: number) => {
    setStartLine(line);
    setEditing(true);
  };
  const finishEditing = async () => {
    await flush();
    setEditing(false);
  };

  useImperativeHandle(ref, () => ({
    startEditing: () => startEditing(1),
    isEditing: () => editing,
    focusEditButton: () => editButtonRef.current?.focus(),
  }), [editing, startEditing]);

  const components = useMemo<Components>(
    () => ({
      ...lineAwareComponents(),
      a: ({ node: _node, href, children, ...rest }) => {
        const slugOfLink = href ? ARTIFACT_HREF.exec(href)?.[1] : undefined;
        if (!slugOfLink) {
          return (
            <a href={href} target="_blank" rel="noreferrer noopener" {...rest}>
              {children}
            </a>
          );
        }
        const target = decodeURIComponent(slugOfLink);
        return (
          <a
            {...rest}
            href={`#/artifacts/${slugOfLink}`}
            className={`artifact-link${isKnown(target) ? "" : " missing"}`}
            onClick={(e) => {
              e.preventDefault();
              onOpenArtifact(target);
            }}
          >
            {children}
          </a>
        );
      },
    }),
    [isKnown, onOpenArtifact],
  );

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault(); // no word selection: we switch to the editor instead
    window.getSelection()?.removeAllRanges();
    startEditing(lineOfClick(e.target, e.currentTarget));
  };

  return (
    <div className="md-box">
      <div className="md-head">
        <h3 className="md-title">Specification</h3>
        {editing && status === "saving" && <span className="md-status">Saving…</span>}
        {editing && status === "saved" && <span className="md-status">Saved</span>}
        {editing && status === "error" && <span className="md-status error-text">Not saved</span>}
        {editing ? (
          <button type="button" className="btn primary sm" onClick={() => void finishEditing()}>
            <Save size={14} aria-hidden /> Save
          </button>
        ) : (
          <button ref={editButtonRef} type="button" className="btn sm" onClick={() => startEditing(1)}>
            <Pencil size={14} aria-hidden /> Edit
          </button>
        )}
      </div>
      {tags.length > 0 && (
        <div className="md-tags" aria-label="Tags">
          {tags.map((tag) => {
            const cfg = tagConfigFor(tag);
            return (
              <TagChip
                key={tag}
                name={tag}
                color={cfg?.color}
                onClick={() => {
                  navigate({ view: "artifacts", id: null });
                  // Set search to #tag by dispatching a custom event the search box can listen to.
                  window.dispatchEvent(new CustomEvent("graph-specs:search", { detail: `#${tag}` }));
                }}
              />
            );
          })}
        </div>
      )}

      {editing ? (
        <>
          {diskChanged && (
            <p className="notice" role="alert">
              This artifact was changed on disk. Your next autosave overwrites that change.{" "}
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  draft.current = content;
                  onDisk.current = norm(content);
                  setReplacement((r) => ({ n: r.n + 1, text: content }));
                  setDiskChanged(false);
                }}
              >
                Load the disk version
              </button>
            </p>
          )}
          <Suspense fallback={<p className="muted">Loading editor…</p>}>
            <MarkdownEditor
              initialValue={draft.current}
              line={startLine}
              replacement={replacement}
              onChange={onChange}
              onSave={() => void finishEditing()}
            />
          </Suspense>
        </>
      ) : (
        <div
          className="md-view"
          onDoubleClick={onDoubleClick}
          title="Double-click to edit"
          data-testid="markdown-view"
        >
          {content.trim() === "" ? (
            <p className="md-placeholder">No content yet. Double-click to write.</p>
          ) : (
            <Markdown remarkPlugins={[remarkGfm]} components={components}>
              {content}
            </Markdown>
          )}
        </div>
      )}
    </div>
  );
});
