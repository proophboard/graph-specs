/**
 * MarkdownDescription
 *
 * Inline markdown renderer with an optional interactive edit mode.
 * Used for compact inline descriptions (e.g. artifact cards, story step
 * descriptions) that need full markdown fidelity: hashtags render as tag
 * pills, `/artifacts/<slug>` links open the artifact, code blocks are
 * highlighted with a copy button, and task-list checkboxes are interactive.
 *
 * When `editable` and `onSave` are provided, double-click (or the edit
 * button / `onEditRequest`) swaps the view for the lazy-loaded Monaco
 * MarkdownEditor — the same one the MarkdownPanel uses — with a small
 * toolbar (code block, table, link) and the editor's full keyboard
 * shortcut set (Ctrl+B/I/K/S, Ctrl+Shift+C, Alt+T) plus `/` artifact
 * autocomplete.
 */

import React, {
  forwardRef,
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import type { Plugin } from "unified";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus, vs } from "react-syntax-highlighter/dist/esm/styles/prism";
import { Check, Code, Copy, Link, Maximize2, Minimize2, Save, Table, X } from "lucide-react";
import { useTheme } from "./theme";
import { TagBadge } from "./icons";
import type { MarkdownEditorHandle } from "./MarkdownEditor";
import type { monaco } from "./monaco";
import type { Root, Text } from "mdast";
import type { Element as HastElement } from "hast";

const MarkdownEditor = lazy(() => import("./MarkdownEditor"));

// ── Artifact links ────────────────────────────────────────────────────────────

const ARTIFACT_HREF = /^\/artifacts\/([^/?#\s]+)$/;

// ── Remark plugin: mute %% placeholder %% tokens in text nodes ───────────────
// Emits raw HTML <span data-pb-placeholder> nodes so rehype-raw can parse them
// into elements. The `span` component handler below applies the muted style.
// Cross-node placeholders (where %% and %% land in different AST siblings due
// to inline code inside the instruction) are handled by scanning siblings.

const DELIM = "%%";

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

interface MdNode { type: string; value?: string; children?: MdNode[] }

function reconstructInlineSource(node: MdNode): string {
  if (node.type === "text") return node.value ?? "";
  if (node.type === "inlineCode") return "`" + (node.value ?? "") + "`";
  if (node.value) return node.value;
  if (node.children) return node.children.map(reconstructInlineSource).join("");
  return "";
}

function makePlaceholderNode(instruction: string): MdNode {
  const inner = instruction.trim();
  if (/^(optional|endoptional)\b/i.test(inner)) return { type: "html", value: "" };
  return { type: "html", value: `<span data-pb-placeholder>${escapeHtml(inner)}</span>` };
}

function remarkTemplatePlaceholders() {
  return (tree: MdNode) => {
    const visit = (node: MdNode) => {
      if (!node.children) return;
      const children = node.children;
      const next: MdNode[] = [];
      let open = false;
      let acc = "";
      for (let i = 0; i < children.length; i++) {
        const child = children[i]!;
        if (!open) {
          if (child.type === "text" && child.value && child.value.includes(DELIM)) {
            const parts = child.value.split(DELIM);
            for (let p = 0; p < parts.length; p++) {
              if (p % 2 === 0) {
                if (parts[p]) next.push({ type: "text", value: parts[p] });
              } else if (p === parts.length - 1) {
                open = true; acc = parts[p]!;
              } else {
                next.push(makePlaceholderNode(parts[p]!));
              }
            }
          } else {
            if (child.children) visit(child);
            next.push(child);
          }
        } else {
          if (child.type === "text" && child.value && child.value.includes(DELIM)) {
            const idx = child.value.indexOf(DELIM);
            acc += child.value.slice(0, idx);
            next.push(makePlaceholderNode(acc));
            open = false; acc = "";
            const rest = child.value.slice(idx + DELIM.length);
            if (rest.includes(DELIM)) {
              const parts = rest.split(DELIM);
              for (let p = 0; p < parts.length; p++) {
                if (p % 2 === 0) { if (parts[p]) next.push({ type: "text", value: parts[p] }); }
                else if (p === parts.length - 1) { open = true; acc = parts[p]!; }
                else next.push(makePlaceholderNode(parts[p]!));
              }
            } else if (rest) {
              next.push({ type: "text", value: rest });
            }
          } else {
            acc += reconstructInlineSource(child);
          }
        }
      }
      if (open && acc) next.push({ type: "text", value: DELIM + acc });
      node.children = next.filter((n) => !(n.type === "html" && n.value === ""));
    };
    visit(tree);
  };
}

// ── Remark plugin: replace #Hashtag tokens in text nodes ─────────────────────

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

// ── Rehype plugin: stamp task-list checkboxes with sequential indices ─────────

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

// ── CodeBlockWithCopy ─────────────────────────────────────────────────────────

interface CodeBlockProps {
  language: string;
  orgLanguage: string;
  code: string;
  dark: boolean;
  /** Forward the parent's double-click handler so clicking the block doesn't swallow it. */
  onDoubleClick?: () => void;
}

const CodeBlockWithCopy = memo(function CodeBlockWithCopy({
  language,
  orgLanguage,
  code,
  dark,
  onDoubleClick,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(`\`\`\`${orgLanguage}\n${code}\n\`\`\``);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div
      className="mdd-code-wrap"
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDoubleClick?.();
      }}
    >
      <SyntaxHighlighter
        language={language}
        style={dark ? vscDarkPlus : vs}
        customStyle={{ margin: 0, fontSize: "13px", padding: "12px", paddingRight: "48px", borderRadius: "6px" }}
      >
        {code}
      </SyntaxHighlighter>
      <button
        type="button"
        className="mdd-copy-btn"
        onClick={handleCopy}
        title={copied ? "Copied!" : "Copy code"}
      >
        {copied ? <Check size={13} className="mdd-copy-ok" /> : <Copy size={13} />}
      </button>
    </div>
  );
});

// ── Toolbar snippet ───────────────────────────────────────────────────────────

const TABLE_SNIPPET =
  "| Column 1 | Column 2 | Column 3 |\n|----------|----------|----------|\n| Cell 1   | Cell 2   | Cell 3   |\n";

// ── Props ──────────────────────────────────────────────────────────────────────

/**
 * Imperative access for hosts that trigger editing from outside the
 * component (e.g. the story graph's Enter / Ctrl+D shortcuts).
 */
export interface MarkdownDescriptionHandle {
  /** Enter edit mode (same as double-click). No-op while already editing. */
  startEditing: () => void;
}

export interface MarkdownDescriptionProps {
  /** Raw markdown string to render. */
  content: string;
  /** Extra class names on the wrapper div. */
  className?: string;
  /**
   * When provided, the description becomes editable: an edit affordance is
   * shown, double-click opens the inline Monaco editor, and task-list
   * checkboxes persist through this callback.
   */
  onSave?: (newContent: string) => Promise<void> | void;
  /**
   * Called when the user double-clicks the rendered content.
   * When `onSave` is set, double-click enters the built-in edit mode instead;
   * hosts without `onSave` can use this for their own edit flow.
   */
  onDoubleClick?: () => void;
  /**
   * Optional ref to a pending single-click timer managed by the host.
   * The image click handler clears it when it detects a double-click so the
   * host's single-click action is not triggered by the second click of a dblclick.
   */
  clickTimerRef?: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  /** Looks a tag config up by tag name, case-insensitive. Drives tag pill colors/icons. */
  tagConfigFor?: (name: string) => { color?: string; icon?: string } | undefined;
  /** Resolves an artifact slug to decide whether an artifact link is dangling. */
  isKnownArtifact?: (slug: string) => boolean;
  /** Placeholder shown when content is empty. Defaults to a double-click hint. */
  placeholder?: string;
}

// ── Component ──────────────────────────────────────────────────────────────────

export const MarkdownDescriptionImpl = forwardRef<MarkdownDescriptionHandle, MarkdownDescriptionProps>(function MarkdownDescriptionImpl({
  content,
  className,
  onSave,
  onDoubleClick,
  clickTimerRef: parentClickTimerRef,
  tagConfigFor,
  isKnownArtifact,
  placeholder,
}, ref) {
  const { effective } = useTheme();
  const dark = effective === "dark";
  const editable = !!onSave;

  const contentRef = useRef(content);
  contentRef.current = content;

  // Image fullscreen
  const [fullscreenSrc, setFullscreenSrc] = useState<string | null>(null);

  // Edit mode state
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const editorHandle = useRef<MarkdownEditorHandle | null>(null);
  const [replacement, setReplacement] = useState({ n: 0, text: "" });
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);

  useEffect(() => {
    if (editing) {
      editorHandle.current?.getEditor()?.layout();
    }
  }, [expanded, editing]);

  const toggleExpanded = useCallback(() => {
    // Capture current draft to preserve it across a forced remount
    const current = editorHandle.current?.getEditor()?.getValue() ?? contentRef.current;
    setReplacement((r) => ({ n: r.n + 1, text: current }));
    setExpanded((v) => !v);
    setEditorEpoch((e) => e + 1); // force MarkdownEditor remount so Monaco recalculates layout
  }, []);

  // Leave edit mode when the host swaps in a different content object
  // (e.g. navigating to another step), unless we're mid-edit on the same text.
  useEffect(() => {
    if (!editing) return;
    const editor = editorHandle.current?.getEditor();
    if (editor && editor.getValue() !== content) setEditing(false);
  }, [content, editing]);

  // Per-image click timer — separates single-click (open fullscreen) from
  // double-click (enter edit mode), since both fire on the same element.
  const localClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickTimerRef = parentClickTimerRef ?? localClickTimerRef;
  const imageClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (localClickTimerRef.current) clearTimeout(localClickTimerRef.current);
      if (imageClickTimerRef.current) clearTimeout(imageClickTimerRef.current);
    };
  }, []);

  // ── Save ───────────────────────────────────────────────────────────────────

  const handleEditSave = useCallback(async () => {
    const text = editorHandle.current?.getEditor()?.getValue() ?? contentRef.current;
    setStatus("saving");
    try {
      await onSave?.(text);
      contentRef.current = text;
      setStatus("idle");
      setEditing(false);
    } catch {
      setStatus("error");
    }
  }, [onSave]);

  const handleEditCancel = useCallback(() => {
    // Discard the draft: the next open pulls contentRef.current as initialValue.
    setReplacement((r) => ({ n: r.n + 1, text: contentRef.current }));
    setEditing(false);
    setStatus("idle");
  }, []);

  // Imperative hook for hosts (e.g. the story graph's Enter / Ctrl+D shortcuts).
  useImperativeHandle(
    ref,
    () => ({
      startEditing: () => {
        if (editable) setEditing(true);
      },
    }),
    [editable],
  );

  // ── Toolbar helpers ────────────────────────────────────────────────────────

  const insertMarkdown = useCallback((before: string, after = "") => {
    editorHandle.current?.insertMarkdown(before, after);
  }, []);

  const handleLinkInsert = useCallback(() => {
    const url = linkUrl.trim() || "https://example.com";
    insertMarkdown("[link text](", `${url})`);
    setLinkUrl("");
    setLinkDialogOpen(false);
    requestAnimationFrame(() => editorHandle.current?.getEditor()?.focus());
  }, [linkUrl, insertMarkdown]);

  // ── Task-list toggle ───────────────────────────────────────────────────────

  const handleTaskListToggle = useCallback(
    (taskIndex: number, checked: boolean) => {
      if (!onSave) return;
      const lines = contentRef.current.split("\n");
      let currentIndex = 0;
      for (let i = 0; i < lines.length; i++) {
        if (/^\s*[-*]\s+\[([ x])\]\s*/i.test(lines[i]!)) {
          if (currentIndex === taskIndex) {
            lines[i] = lines[i]!.replace(
              /^(\s*)([-*])\s+\[[ x]\]\s*/,
              `$1$2 ${checked ? "[x]" : "[ ]"} `,
            );
            const newContent = lines.join("\n");
            contentRef.current = newContent;
            void onSave(newContent);
            return;
          }
          currentIndex++;
        }
      }
    },
    [onSave],
  );

  // ── Markdown components ────────────────────────────────────────────────────

  const components = useMemo(
    () => ({
      hashtag: ({ node }: any) => {
        const name = String((node as HastElement | undefined)?.properties?.name ?? "");
        const cfg = tagConfigFor?.(name);
        return (
          <TagBadge
            name={name}
            color={cfg?.color}
            icon={cfg?.icon}
            onClick={() => {
              window.dispatchEvent(new CustomEvent("graph-specs:search", { detail: `#${name}` }));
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

      a: ({ href, children, ...rest }: any) => {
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
            className={`artifact-link${isKnownArtifact && !isKnownArtifact(target) ? " missing" : ""}`}
            onClick={(e: React.MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
              window.location.hash = `#/artifacts/${encodeURIComponent(target)}`;
            }}
          >
            {children}
          </a>
        );
      },

      // Task-list checkboxes — interactive when onSave is provided.
      input: (props: any) => {
        if (props.type === "checkbox") {
          const interactive = editable;
          return (
            <input
              type="checkbox"
              checked={props.checked || false}
              disabled={!interactive}
              onChange={(e) => {
                if (!interactive) return;
                e.stopPropagation();
                const idx = props["data-task-index"];
                if (idx !== undefined) handleTaskListToggle(idx, e.target.checked);
              }}
              onClick={(e) => e.stopPropagation()}
              className={`mdd-task-cb${interactive ? " mdd-task-cb-interactive" : ""}`}
            />
          );
        }
        return <input {...props} />;
      },

      // Images — click to fullscreen (double-click threshold to avoid
      // triggering fullscreen on the second click of a parent dblclick).
      img: ({ src, alt }: any) => (
        <img
          src={src}
          alt={alt ?? ""}
          className="mdd-img"
          loading="lazy"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            if (imageClickTimerRef.current) {
              clearTimeout(imageClickTimerRef.current);
              imageClickTimerRef.current = null;
              return;
            }
            imageClickTimerRef.current = setTimeout(() => {
              if (src) setFullscreenSrc(src);
              imageClickTimerRef.current = null;
            }, 250);
          }}
          role="button"
          aria-label={`View ${alt || "image"} fullscreen`}
          style={{ cursor: "zoom-in" }}
        />
      ),

      // Fenced code blocks with syntax highlighting + copy button.
      code: ({ className: cls, children }: any) => {
        const match = /language-([\w-]+)/.exec(cls || "");
        const orgLanguage = match ? match[1]! : "";
        const isInline = !cls;

        if (!isInline) {
          return (
            <CodeBlockWithCopy
              language={orgLanguage || "text"}
              orgLanguage={orgLanguage}
              code={String(children).replace(/\n$/, "")}
              dark={dark}
              onDoubleClick={editable ? () => setEditing(true) : onDoubleClick}
            />
          );
        }
        return <code className="mdd-inline-code">{children}</code>;
      },
    }),
    [
      editable,
      handleTaskListToggle,
      dark,
      onDoubleClick,
      tagConfigFor,
      isKnownArtifact,
    ],
  );

  // Normalize leading tabs → spaces (remark needs this for nested lists).
  const normalizedContent = content.replace(/^[ \t]+/gm, (s) => s.replace(/\t/g, "  "));

  // ── Edit mode ──────────────────────────────────────────────────────────────

  if (editing && editable) {
    return (
      <div className={`mdd-editor-box${expanded ? " expanded" : ""}`}>
        <div className="mdd-toolbar">
          <button
            type="button"
            className="md-tb-btn"
            title="Code block (Ctrl+Shift+C)"
            onClick={() => insertMarkdown("```\n", "\n```")}
          >
            <Code size={14} />
          </button>
          <button
            type="button"
            className="md-tb-btn"
            title="Table (Alt+T)"
            onClick={() => insertMarkdown(TABLE_SNIPPET)}
          >
            <Table size={14} />
          </button>
          <button
            type="button"
            className="md-tb-btn"
            title="Link (Ctrl+K)"
            onClick={() => setLinkDialogOpen(true)}
          >
            <Link size={14} />
          </button>
          <button
            type="button"
            className="md-tb-btn"
            title={expanded ? "Contract" : "Expand"}
            onClick={toggleExpanded}
          >
            {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <span className="mdd-toolbar-spacer" />
          {status === "saving" && <span className="md-status">Saving…</span>}
          {status === "error" && <span className="md-status error-text">Not saved</span>}
          <button
            type="button"
            className="btn ghost icon"
            title="Cancel"
            onClick={handleEditCancel}
          >
            <X size={15} />
          </button>
          <button
            type="button"
            className="btn primary icon"
            title="Save (Ctrl+S)"
            onClick={() => void handleEditSave()}
          >
            <Save size={15} />
          </button>
        </div>
        <Suspense fallback={<p className="muted">Loading editor…</p>}>
          <MarkdownEditor
            key={editorEpoch}
            ref={editorHandle}
            initialValue={contentRef.current}
            line={1}
            replacement={replacement}
            onChange={() => undefined}
            onSave={() => void handleEditSave()}
            onCancel={handleEditCancel}
            onLinkShortcut={() => setLinkDialogOpen(true)}
          />
        </Suspense>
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
                className="md-dialog-input"
                placeholder="https://example.com"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleLinkInsert();
                  if (e.key === "Escape") setLinkDialogOpen(false);
                }}
                autoFocus
              />
              <div className="md-dialog-actions">
                <button type="button" className="btn sm" onClick={() => setLinkDialogOpen(false)}>
                  Cancel
                </button>
                <button type="button" className="btn primary sm" onClick={handleLinkInsert}>
                  Insert
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── View mode ──────────────────────────────────────────────────────────────

  return (
    <>
      <div
        className={`mdd-root${className ? ` ${className}` : ""}`}
        onDoubleClick={editable ? () => setEditing(true) : onDoubleClick}
      >
        {content.trim() === "" ? (
          <p className="mdd-placeholder">
            {placeholder ?? (editable ? "Double-click to add a description…" : "")}
          </p>
        ) : (
          <ReactMarkdown
            remarkPlugins={[remarkGfm, remarkHashtags, remarkTemplatePlaceholders]}
            rehypePlugins={[rehypeRaw as unknown as any, rehypeTaskListIndices]}
            remarkRehypeOptions={{ handlers: { hashtag: hashtagHandler } as never }}
            components={components}
            urlTransform={(v) => v}
          >
            {normalizedContent}
          </ReactMarkdown>
        )}
        {editable && (
          <button
            type="button"
            className="btn ghost icon mdd-edit-btn"
            title="Edit description"
            onClick={() => setEditing(true)}
          >
            <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              <path d="m15 5 4 4" />
            </svg>
          </button>
        )}
      </div>

      {/* Image fullscreen overlay */}
      {fullscreenSrc && (
        <div
          className="mdd-fullscreen-backdrop"
          onClick={() => setFullscreenSrc(null)}
        >
          <button
            type="button"
            className="mdd-fullscreen-close"
            onClick={() => setFullscreenSrc(null)}
            title="Close"
          >
            <X size={20} />
          </button>
          <img
            src={fullscreenSrc}
            alt="Fullscreen view"
            className="mdd-fullscreen-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
});

// memo(): rendering the markdown (ReactMarkdown + syntax highlighting) is the
// single most expensive leaf in the story graph. Hosts (StoryGraph rows,
// artifact cards) keep their props identity-stable, so memo() lets an unrelated
// state update elsewhere — or a sibling description being edited — skip this
// subtree entirely.
export const MarkdownDescription = memo(MarkdownDescriptionImpl);
