/**
 * MarkdownDescription
 *
 * Inline markdown renderer with an optional interactive edit mode.
 * Used for compact inline descriptions (e.g. artifact cards, node tooltips).
 *
 * Ported from pb-reloaded/eventflow-designer — stripped of prooph-board
 * specifics: no signed-URL processing, no Mermaid/HTML preview editors,
 * no @mentions, no sticky-note variant, no compact mode, no template
 * placeholders. Those can be re-added when needed.
 *
 * Features kept:
 *   - Fenced code blocks with syntax highlighting (react-syntax-highlighter)
 *     and a copy-to-clipboard button.
 *   - Interactive task-list checkboxes when `onContentChange` is provided.
 *   - Image fullscreen overlay on click.
 *   - Double-click-to-edit via the `onDoubleClick` prop.
 *   - `className` / `style` forwarded to the wrapper div.
 */

import React, {
  memo,
  useCallback,
  useEffect,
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
import { Check, Copy, X } from "lucide-react";
import { useTheme } from "./theme";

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

// ── Props ──────────────────────────────────────────────────────────────────────

export interface MarkdownDescriptionProps {
  /** Raw markdown string to render. */
  content: string;
  /** Extra class names on the wrapper div. */
  className?: string;
  /**
   * When provided, task-list checkboxes are interactive and call this with the
   * updated markdown whenever a checkbox is toggled.
   */
  onContentChange?: (newContent: string) => void;
  /**
   * Called when the user double-clicks the rendered content.
   * Typically used by the host to enter an inline edit mode.
   */
  onDoubleClick?: () => void;
  /**
   * Optional ref to a pending single-click timer managed by the host.
   * The image click handler clears it when it detects a double-click so the
   * host's single-click action is not triggered by the second click of a dblclick.
   */
  clickTimerRef?: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
}

// ── Component ──────────────────────────────────────────────────────────────────

export function MarkdownDescription({
  content,
  className,
  onContentChange,
  onDoubleClick,
  clickTimerRef: parentClickTimerRef,
}: MarkdownDescriptionProps) {
  const { effective } = useTheme();
  const dark = effective === "dark";

  const contentRef = useRef(content);
  contentRef.current = content;

  // Image fullscreen
  const [fullscreenSrc, setFullscreenSrc] = useState<string | null>(null);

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

  // ── Task-list toggle ───────────────────────────────────────────────────────

  const handleTaskListToggle = useCallback(
    (taskIndex: number, checked: boolean) => {
      if (!onContentChange) return;
      const lines = contentRef.current.split("\n");
      let currentIndex = 0;
      for (let i = 0; i < lines.length; i++) {
        if (/^\s*[-*]\s+\[([ x])\]\s*/i.test(lines[i]!)) {
          if (currentIndex === taskIndex) {
            lines[i] = lines[i]!.replace(
              /^(\s*)([-*])\s+\[[ x]\]\s*/,
              `$1$2 ${checked ? "[x]" : "[ ]"} `,
            );
            onContentChange(lines.join("\n"));
            return;
          }
          currentIndex++;
        }
      }
    },
    [onContentChange],
  );

  // ── Markdown components ────────────────────────────────────────────────────

  const components = useMemo(
    () => ({
      // Task-list checkboxes — interactive when onContentChange is provided.
      input: (props: any) => {
        if (props.type === "checkbox") {
          const interactive = !!onContentChange;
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
              onDoubleClick={onDoubleClick}
            />
          );
        }
        return <code className="mdd-inline-code">{children}</code>;
      },
    }),
    // onDoubleClick is a function reference — include it so the code block
    // double-click handler always has the latest version.
    [onContentChange, handleTaskListToggle, dark, onDoubleClick],
  );

  // Normalize leading tabs → spaces (remark needs this for nested lists).
  const normalizedContent = content.replace(/^[ \t]+/gm, (s) => s.replace(/\t/g, "  "));

  return (
    <>
      <div className={`mdd-root${className ? ` ${className}` : ""}`}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeRaw as unknown as any, rehypeTaskListIndices]}
          components={components}
          urlTransform={(v) => v}
        >
          {normalizedContent}
        </ReactMarkdown>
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
}
