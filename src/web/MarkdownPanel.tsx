import {
  createElement,
  forwardRef,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import type { Plugin } from "unified";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus, vs } from "react-syntax-highlighter/dist/esm/styles/prism";
import {
  Bold,
  Check,
  CheckSquare,
  Code,
  Copy,
  Italic,
  Link,
  List,
  Pencil,
  Quote,
  Save,
  Strikethrough,
  Table,
  X,
} from "lucide-react";
import { api, errorMessage } from "./api";
import { TagBadge } from "./icons";
import { useToast } from "./toast";
import type { TagConfigEntry } from "./data";
import type { Root, Text } from "mdast";
import type { Element as HastElement } from "hast";
import { TableOfContents, extractHeadings, type TocHeading } from "./TableOfContents";
import type { MarkdownEditorHandle } from "./MarkdownEditor";
import { useTheme } from "./theme";

// ── Remark plugin: replace #Hashtag tokens in text nodes ────────────────────

const HASHTAG_RE = /(?<![A-Za-z0-9_])#([A-Za-z_][A-Za-z0-9_]*)/g;

interface HashtagNode {
  type: "hashtag";
  name: string;
}

function remarkHashtags() {
  return (tree: Root) => {
    visitParents(tree as unknown as { children?: unknown[] });
  };
}

function visitParents(node: { children?: unknown[] }) {
  if (!node.children) return;
  const next: unknown[] = [];
  for (const child of node.children) {
    const c = child as { type: string; children?: unknown[]; value?: string };
    if (c.type === "text" && typeof c.value === "string") {
      next.push(...splitHashtags(c.value));
    } else {
      if (c.type !== "code" && c.type !== "inlineCode") {
        visitParents(c as { children?: unknown[] });
      }
      next.push(c);
    }
  }
  node.children = next;
}

function splitHashtags(text: string): (Text | HashtagNode)[] {
  const result: (Text | HashtagNode)[] = [];
  HASHTAG_RE.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = HASHTAG_RE.exec(text)) !== null) {
    if (m.index > last) result.push({ type: "text", value: text.slice(last, m.index) } as Text);
    result.push({ type: "hashtag", name: m[1] as string } as unknown as HashtagNode);
    last = m.index + m[0].length;
  }
  if (last < text.length) result.push({ type: "text", value: text.slice(last) } as Text);
  return result.length ? result : [{ type: "text", value: text } as Text];
}

const hashtagHandler = (_state: unknown, node: HashtagNode): HastElement => ({
  type: "element",
  tagName: "hashtag",
  properties: { name: node.name },
  children: [],
});

// ── Rehype plugin: stamp task-list checkboxes with sequential indices ────────

const rehypeTaskListIndices: Plugin = () => (tree) => {
  let taskIndex = 0;
  const visit = (node: any) => {
    if (node.type === "element" && node.tagName === "input" && node.properties?.type === "checkbox") {
      node.properties["data-task-index"] = taskIndex++;
    }
    if (node.type === "element" && node.tagName === "li") {
      const hasCheckbox = node.children?.some(
        (c: any) => c.type === "element" && c.tagName === "input" && c.properties?.type === "checkbox",
      );
      if (hasCheckbox) node.properties["data-task-item"] = "true";
    }
    if (node.type === "element" && node.tagName === "ul") {
      const hasTaskItem = node.children?.some(
        (c: any) => c.type === "element" && c.tagName === "li" && c.properties?.["data-task-item"],
      );
      if (hasTaskItem) node.properties["data-task-list"] = "true";
    }
    node.children?.forEach(visit);
  };
  visit(tree);
};

// ── CodeBlockWithCopy ────────────────────────────────────────────────────────

interface CodeBlockWithCopyProps {
  language: string;
  orgLanguage: string;
  code: string;
  dark: boolean;
}

function CodeBlockWithCopy({ language, orgLanguage, code, dark }: CodeBlockWithCopyProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`\`\`\`${orgLanguage}\n${code}\n\`\`\``);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="code-block-wrap">
      <SyntaxHighlighter
        language={language}
        style={dark ? vscDarkPlus : vs}
        customStyle={{ margin: 0, fontSize: "13px", padding: "12px", paddingRight: "48px", borderRadius: "6px" }}
      >
        {code}
      </SyntaxHighlighter>
      <button type="button" className="code-copy-btn" onClick={handleCopy} title={copied ? "Copied!" : "Copy code"}>
        {copied ? <Check size={14} className="code-copy-ok" /> : <Copy size={14} />}
      </button>
    </div>
  );
}

// ── Lazy editor ─────────────────────────────────────────────────────────────

const MarkdownEditor = lazy(() => import("./MarkdownEditor"));

// ── Helpers ──────────────────────────────────────────────────────────────────

const AUTOSAVE_MS = 800;
const norm = (text: string) => text.replace(/\s+$/, "");
const ARTIFACT_HREF = /^\/artifacts\/([^/?#\s]+)$/;

// ── Remark plugin: mute %% placeholder %% tokens in text nodes ───────────────
// Identical approach to MarkdownDescription: emits raw HTML <span data-pb-placeholder>
// nodes that rehype-raw parses, then the span component below styles them.

const DELIM_MP = "%%";

function escapeHtmlMp(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

interface MdNodeMp { type: string; value?: string; children?: MdNodeMp[] }

function reconstructMp(node: MdNodeMp): string {
  if (node.type === "text") return node.value ?? "";
  if (node.type === "inlineCode") return "`" + (node.value ?? "") + "`";
  if (node.value) return node.value;
  if (node.children) return node.children.map(reconstructMp).join("");
  return "";
}

function makePlaceholderMp(instruction: string): MdNodeMp {
  const inner = instruction.trim();
  if (/^(optional|endoptional)\b/i.test(inner)) return { type: "html", value: "" };
  return { type: "html", value: `<span data-pb-placeholder>${escapeHtmlMp(inner)}</span>` };
}

function remarkTemplatePlaceholders() {
  return (tree: MdNodeMp) => {
    const visit = (node: MdNodeMp) => {
      if (!node.children) return;
      const children = node.children;
      const next: MdNodeMp[] = [];
      let open = false;
      let acc = "";
      for (let i = 0; i < children.length; i++) {
        const child = children[i]!;
        if (!open) {
          if (child.type === "text" && child.value && child.value.includes(DELIM_MP)) {
            const parts = child.value.split(DELIM_MP);
            for (let p = 0; p < parts.length; p++) {
              if (p % 2 === 0) { if (parts[p]) next.push({ type: "text", value: parts[p] }); }
              else if (p === parts.length - 1) { open = true; acc = parts[p]!; }
              else next.push(makePlaceholderMp(parts[p]!));
            }
          } else {
            if (child.children) visit(child);
            next.push(child);
          }
        } else {
          if (child.type === "text" && child.value && child.value.includes(DELIM_MP)) {
            const idx = child.value.indexOf(DELIM_MP);
            acc += child.value.slice(0, idx);
            next.push(makePlaceholderMp(acc));
            open = false; acc = "";
            const rest = child.value.slice(idx + DELIM_MP.length);
            if (rest.includes(DELIM_MP)) {
              const parts = rest.split(DELIM_MP);
              for (let p = 0; p < parts.length; p++) {
                if (p % 2 === 0) { if (parts[p]) next.push({ type: "text", value: parts[p] }); }
                else if (p === parts.length - 1) { open = true; acc = parts[p]!; }
                else next.push(makePlaceholderMp(parts[p]!));
              }
            } else if (rest) {
              next.push({ type: "text", value: rest });
            }
          } else {
            acc += reconstructMp(child);
          }
        }
      }
      if (open && acc) next.push({ type: "text", value: DELIM_MP + acc });
      node.children = next.filter((n) => !(n.type === "html" && n.value === ""));
    };
    visit(tree);
  };
}

const TABLE_SNIPPET =
  "| Column 1 | Column 2 | Column 3 |\n|----------|----------|----------|\n| Cell 1   | Cell 2   | Cell 3   |\n";
const TASK_LIST_SNIPPET = "- [ ] Task\n- [ ] Another task\n- [x] Completed task\n";

const BLOCKS = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre", "blockquote", "table", "tr"] as const;

function lineAwareComponents(): Components {
  const components: Record<string, unknown> = {};
  for (const tag of BLOCKS) {
    components[tag] = ({ node, ...props }: Record<string, unknown> & ExtraProps) =>
      createElement(tag, { ...props, "data-line": node?.position?.start.line });
  }
  return components as Components;
}

export function lineOfClick(target: EventTarget | null, root: HTMLElement): number {
  let el = target instanceof Element ? target : null;
  while (el && el !== root) {
    const line = Number(el.getAttribute("data-line"));
    if (line > 0) return line;
    el = el.parentElement;
  }
  return 1;
}

// ── Public types ─────────────────────────────────────────────────────────────

export interface MarkdownPanelHandle {
  startEditing: (line?: number) => void;
  isEditing: () => boolean;
  focusEditButton: () => void;
  /** Resets the panel to view mode with new content, discarding any unsaved draft. */
  reset: (newContent: string) => void;
}

interface Props {
  slug: string;
  content: string;
  tagConfigFor: (name: string) => TagConfigEntry | undefined;
  onSaved: () => void;
  onOpenArtifact: (slug: string) => void;
  isKnown: (slug: string) => boolean;
  /**
   * When provided, called instead of `api.changeArtifactMarkdown` to persist
   * the content. Receives the current markdown text; should throw on failure.
   * Use this for non-artifact contexts (e.g. story descriptions).
   */
  onSave?: (content: string) => Promise<void>;
  /** Placeholder shown when content is empty and the panel is in read mode. */
  placeholder?: string;
  /** Header title. Defaults to "Specification". */
  title?: string;
}

// ── Component ────────────────────────────────────────────────────────────────

export const MarkdownPanel = forwardRef<MarkdownPanelHandle, Props>(function MarkdownPanel(
  { slug, content, tagConfigFor, onSaved, onOpenArtifact, isKnown, onSave, placeholder, title }: Props,
  ref: React.ForwardedRef<MarkdownPanelHandle>,
) {
  const toast = useToast();
  const { effective: theme } = useTheme();
  const dark = theme === "dark";

  const [editing, setEditing] = useState(false);
  const [startLine, setStartLine] = useState(1);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [diskChanged, setDiskChanged] = useState(false);
  const [replacement, setReplacement] = useState({ n: 0, text: "" });

  // ToC
  const [tocOpen, setTocOpen] = useState(false);
  const [activeTocIndex, setActiveTocIndex] = useState(0);
  const isScrollingToHeadingRef = useRef(false);

  // Link insert dialog (opened by toolbar button or Ctrl+K)
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const linkInputRef = useRef<HTMLInputElement>(null);

  // Image fullscreen dialog
  const [fullscreenSrc, setFullscreenSrc] = useState<string | null>(null);

  const editButtonRef = useRef<HTMLButtonElement>(null);
  const editorHandle = useRef<MarkdownEditorHandle | null>(null);
  const draft = useRef(content);
  const onDisk = useRef(norm(content));
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const callbacks = useRef({ onSaved, toast, onSave });
  callbacks.current = { onSaved, toast, onSave };
  const mdViewRef = useRef<HTMLDivElement>(null);

  // Headings derived from draft content (updated on every onChange to keep ToC in sync while editing).
  const [draftContent, setDraftContent] = useState(content);
  const tocHeadings = useMemo(() => extractHeadings(draftContent), [draftContent]);

  // ── Save / flush ──────────────────────────────────────────────────────────

  const save = useCallback(
    (text: string) => {
      chain.current = chain.current.then(async () => {
        if (norm(text) === onDisk.current) return;
        setStatus("saving");
        try {
          if (callbacks.current.onSave) {
            await callbacks.current.onSave(text);
          } else {
            await api.changeArtifactMarkdown({ slug, content: text });
          }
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

  useEffect(() => {
    const onHide = () => void flush();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      void flush();
    };
  }, [flush]);

  useEffect(() => {
    if (!editing) {
      draft.current = content;
      onDisk.current = norm(content);
      setDraftContent(content);
      setDiskChanged(false);
    } else if (norm(content) !== onDisk.current && norm(content) !== norm(draft.current)) {
      setDiskChanged(true);
    }
  }, [content, editing]);

  const onChange = (text: string) => {
    draft.current = text;
    setDraftContent(text);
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
    startEditing: (line = 0) => startEditing(line),
    isEditing: () => editing,
    focusEditButton: () => editButtonRef.current?.focus(),
    reset: (newContent: string) => {
      clearTimeout(timer.current);
      draft.current = newContent;
      onDisk.current = norm(newContent);
      setDraftContent(newContent);
      setEditing(false);
      setStatus("idle");
      setDiskChanged(false);
      setReplacement({ n: 0, text: newContent });
    },
  }), [editing]);

  // ── Task list toggle (read mode) ──────────────────────────────────────────

  const handleTaskToggle = useCallback(
    (taskIndex: number, checked: boolean) => {
      const lines = draft.current.split("\n");
      let currentIndex = 0;
      for (let i = 0; i < lines.length; i++) {
        if (/^\s*[-*]\s+\[([ x])\]\s*/i.test(lines[i]!)) {
          if (currentIndex === taskIndex) {
            lines[i] = lines[i]!.replace(/^(\s*)([-*])\s+\[[ x]\]\s*/, `$1$2 ${checked ? "[x]" : "[ ]"} `);
            const newContent = lines.join("\n");
            draft.current = newContent;
            setDraftContent(newContent);
            void save(newContent);
            return;
          }
          currentIndex++;
        }
      }
    },
    [save],
  );

  // ── Toolbar insert helpers ─────────────────────────────────────────────────

  const insertMarkdown = useCallback((before: string, after = "") => {
    editorHandle.current?.insertMarkdown(before, after);
  }, []);

  const handleLinkInsert = useCallback(() => {
    const url = linkUrl.trim() || "https://example.com";
    insertMarkdown("[link text](", `${url})`);
    setLinkUrl("");
    setLinkDialogOpen(false);
    // Re-focus editor after dialog closes.
    requestAnimationFrame(() => editorHandle.current?.getEditor()?.focus());
  }, [linkUrl, insertMarkdown]);

  // ── ToC heading click ─────────────────────────────────────────────────────

  const handleTocHeadingClick = useCallback(
    (heading: TocHeading) => {
      const idx = tocHeadings.findIndex((h) => h.text === heading.text);
      if (idx >= 0) setActiveTocIndex(idx);

      if (editing) {
        // Jump Monaco editor to the heading line.
        const editor = editorHandle.current?.getEditor();
        if (!editor) return;
        const model = editor.getModel();
        if (!model) return;
        const lines = model.getValue().split("\n");
        for (let i = 0; i < lines.length; i++) {
          const m = lines[i]!.match(/^(#{1,3})\s+(.+)$/);
          if (m) {
            const text = m[2]!
              .replace(/\*\*(.+?)\*\*/g, "$1")
              .replace(/\*(.+?)\*/g, "$1")
              .replace(/`(.+?)`/g, "$1")
              .replace(/\[(.+?)\]\(.+?\)/g, "$1")
              .trim();
            if (text === heading.text) {
              editorHandle.current?.jumpToLine(i + 1);
              return;
            }
          }
        }
        return;
      }

      // Scroll the rendered heading into view.
      const mdView = mdViewRef.current;
      if (!mdView) return;
      const headingEls = mdView.querySelectorAll("h1, h2, h3");
      for (const el of headingEls) {
        if (el.textContent?.trim() === heading.text) {
          isScrollingToHeadingRef.current = true;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              el.scrollIntoView({ behavior: "smooth", block: "start" });
              setTimeout(() => { isScrollingToHeadingRef.current = false; }, 600);
            }),
          );
          return;
        }
      }
    },
    [editing, tocHeadings],
  );

  // ── Scroll-spy (read mode) ────────────────────────────────────────────────

  useEffect(() => {
    if (!tocOpen || editing || tocHeadings.length === 0) return;
    const mdView = mdViewRef.current;
    if (!mdView) return;

    const handleScroll = () => {
      if (isScrollingToHeadingRef.current) return;
      const headingEls = mdView.querySelectorAll("h1, h2, h3");
      if (!headingEls.length) return;
      const viewTop = mdView.getBoundingClientRect().top;
      let activeIdx = 0;
      headingEls.forEach((el, i) => {
        if (el.getBoundingClientRect().top <= viewTop + 60) activeIdx = i;
      });
      setActiveTocIndex(activeIdx);
    };

    // The scroll container is the nearest scrollable ancestor of md-view.
    const scrollEl = mdView.closest(".md-scroll") ?? mdView.parentElement ?? window;
    scrollEl.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => scrollEl.removeEventListener("scroll", handleScroll);
  }, [tocOpen, editing, tocHeadings, draftContent]);

  // ── Cursor-spy (edit mode) ────────────────────────────────────────────────

  useEffect(() => {
    if (!tocOpen || !editing || tocHeadings.length === 0) return;
    const editor = editorHandle.current?.getEditor();
    if (!editor) return;

    const disposable = editor.onDidChangeCursorPosition(() => {
      const position = editor.getPosition();
      const model = editor.getModel();
      if (!position || !model) return;
      const cursorLine = position.lineNumber;
      let activeIdx = 0;
      let headingIdx = 0;
      for (let i = 1; i <= Math.min(cursorLine, model.getLineCount()); i++) {
        if (/^#{1,3}\s+.+$/.test(model.getLineContent(i))) {
          activeIdx = headingIdx++;
        }
      }
      setActiveTocIndex(activeIdx);
    });

    return () => disposable.dispose();
  }, [tocOpen, editing, tocHeadings]);

  // ── react-markdown components ─────────────────────────────────────────────

  const components = useMemo<Components>(
    () => ({
      ...lineAwareComponents(),

      hashtag: ({ node }: ExtraProps) => {
        const name = String((node as HastElement | undefined)?.properties?.name ?? "");
        const cfg = tagConfigFor(name);
        return (
          <TagBadge
            name={name}
            color={cfg?.color}
            icon={cfg?.icon}
            onClick={() => {
              window.dispatchEvent(new CustomEvent("pb-gdd:search", { detail: `#${name}` }));
            }}
          />
        );
      },

      span: ({ node, children, ...rest }: any) => {
        if ((node as HastElement | undefined)?.properties?.dataPbPlaceholder !== undefined) {
          return <span className="template-placeholder">{children}</span>;
        }
        return <span {...rest}>{children}</span>;
      },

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

      img: ({ src, alt }) => (
        <img
          src={src}
          alt={alt ?? ""}
          className="md-img"
          loading="lazy"
          onClick={src ? () => setFullscreenSrc(src) : undefined}
          style={src ? { cursor: "zoom-in" } : undefined}
        />
      ),

      // Task-list checkboxes — interactive in read mode.
      input: (props: any) => {
        if (props.type === "checkbox") {
          return (
            <input
              type="checkbox"
              checked={props.checked || false}
              className="md-task-cb"
              onChange={(e) => {
                e.stopPropagation();
                const idx = props["data-task-index"];
                if (idx !== undefined) handleTaskToggle(idx, e.target.checked);
              }}
              onClick={(e) => e.stopPropagation()}
            />
          );
        }
        return <input {...props} />;
      },

      // Fenced code blocks — syntax-highlighted + copy button.
      code: ({ className, children }: any) => {
        const match = /language-([\w-]+)/.exec(className || "");
        const orgLanguage = match ? match[1] : "";
        const isInline = !className;

        if (!isInline && orgLanguage) {
          return (
            <CodeBlockWithCopy
              language={orgLanguage}
              orgLanguage={orgLanguage}
              code={String(children).replace(/\n$/, "")}
              dark={dark}
            />
          );
        }
        // Plain fenced block (no language tag) — still add copy.
        if (!isInline) {
          return (
            <CodeBlockWithCopy
              language="text"
              orgLanguage=""
              code={String(children).replace(/\n$/, "")}
              dark={dark}
            />
          );
        }
        // Inline code.
        return <code className="md-inline-code">{children}</code>;
      },
    }),
    [isKnown, onOpenArtifact, tagConfigFor, handleTaskToggle, dark],
  );

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="md-box">
      {/* Header */}
      <div className="md-head">
        <button
          type="button"
          className={`btn icon sm${tocOpen ? " active" : ""}`}
          title={tocOpen ? "Hide table of contents" : "Show table of contents"}
          onClick={() => setTocOpen((o) => !o)}
          aria-pressed={tocOpen}
        >
          <List size={14} aria-hidden />
        </button>
        <h3 className="md-title">{title ?? "Specification"}</h3>
        {editing && status === "saving" && <span className="md-status">Saving…</span>}
        {editing && status === "saved" && <span className="md-status">Saved</span>}
        {editing && status === "error" && <span className="md-status error-text">Not saved</span>}
        {editing ? (
          <button type="button" className="btn primary sm" onClick={() => void finishEditing()}>
            <Save size={14} aria-hidden /> Save
          </button>
        ) : (
          <button ref={editButtonRef} type="button" className="btn sm" onClick={() => startEditing(0)}>
            <Pencil size={14} aria-hidden /> Edit
          </button>
        )}
      </div>

      {/* Formatting toolbar — only in edit mode */}
      {editing && (
        <div className="md-toolbar">
          <button type="button" className="md-tb-btn" title="Bold (Ctrl+B)" onClick={() => insertMarkdown("**", "**")}>
            <Bold size={14} />
          </button>
          <button type="button" className="md-tb-btn" title="Italic (Ctrl+I)" onClick={() => insertMarkdown("*", "*")}>
            <Italic size={14} />
          </button>
          <button type="button" className="md-tb-btn" title="Strikethrough" onClick={() => insertMarkdown("~~", "~~")}>
            <Strikethrough size={14} />
          </button>
          <div className="md-tb-sep" />
          <button type="button" className="md-tb-btn" title="Task list" onClick={() => insertMarkdown(TASK_LIST_SNIPPET)}>
            <CheckSquare size={14} />
          </button>
          <button type="button" className="md-tb-btn" title="Bullet list" onClick={() => insertMarkdown("- ")}>
            <List size={14} />
          </button>
          <button type="button" className="md-tb-btn" title="Blockquote" onClick={() => insertMarkdown("> ")}>
            <Quote size={14} />
          </button>
          <button type="button" className="md-tb-btn" title="Table (Alt+T)" onClick={() => insertMarkdown(TABLE_SNIPPET)}>
            <Table size={14} />
          </button>
          <button type="button" className="md-tb-btn" title="Code block (Ctrl+Shift+C)" onClick={() => insertMarkdown("```\n", "\n```")}>
            <Code size={14} />
          </button>
          <button type="button" className="md-tb-btn" title="Link (Ctrl+K)" onClick={() => setLinkDialogOpen(true)}>
            <Link size={14} />
          </button>
        </div>
      )}

      {/* Body: ToC sidebar + content */}
      <div className={`md-body${tocOpen ? " md-body-toc" : ""}`}>
        {tocOpen && (
          <div className="md-toc-sidebar">
            <TableOfContents
              headings={tocHeadings}
              activeIndex={activeTocIndex}
              onHeadingClick={handleTocHeadingClick}
            />
          </div>
        )}

        <div className="md-content">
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
                  ref={editorHandle}
                  initialValue={draft.current}
                  line={startLine}
                  replacement={replacement}
                  onChange={onChange}
                  onSave={() => void finishEditing()}
                  onCancel={() => setEditing(false)}
                  onLinkShortcut={() => setLinkDialogOpen(true)}
                />
              </Suspense>
            </>
          ) : (
            <div
              ref={mdViewRef}
              className="md-view"
              onDoubleClick={(e: MouseEvent<HTMLDivElement>) => {
                e.preventDefault();
                window.getSelection()?.removeAllRanges();
                startEditing(lineOfClick(e.target, e.currentTarget));
              }}
              title="Double-click to edit"
              data-testid="markdown-view"
            >
              {content.trim() === "" ? (
                <p className="md-placeholder">{placeholder ?? "No content yet. Double-click to write."}</p>
              ) : (
                <Markdown
                  remarkPlugins={[remarkGfm, remarkHashtags, remarkTemplatePlaceholders]}
                  rehypePlugins={[rehypeRaw as unknown as any, rehypeTaskListIndices]}
                  remarkRehypeOptions={{ handlers: { hashtag: hashtagHandler } as never }}
                  components={components}
                >
                  {content}
                </Markdown>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Link insert dialog */}
      {linkDialogOpen && (
        <div className="md-dialog-backdrop" onClick={() => setLinkDialogOpen(false)}>
          <div className="md-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="md-dialog-head">
              <span>Insert Link</span>
              <button type="button" className="btn icon sm" onClick={() => setLinkDialogOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <input
              ref={linkInputRef}
              className="md-dialog-input"
              placeholder="https://example.com"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleLinkInsert(); if (e.key === "Escape") setLinkDialogOpen(false); }}
              autoFocus
            />
            <div className="md-dialog-actions">
              <button type="button" className="btn sm" onClick={() => setLinkDialogOpen(false)}>Cancel</button>
              <button type="button" className="btn primary sm" onClick={handleLinkInsert}>Insert</button>
            </div>
          </div>
        </div>
      )}

      {/* Image fullscreen */}
      {fullscreenSrc && (
        <div className="md-fullscreen-backdrop" onClick={() => setFullscreenSrc(null)}>
          <button
            type="button"
            className="md-fullscreen-close btn icon"
            onClick={() => setFullscreenSrc(null)}
            title="Close"
          >
            <X size={20} />
          </button>
          <img
            src={fullscreenSrc}
            alt="Fullscreen view"
            className="md-fullscreen-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
});
