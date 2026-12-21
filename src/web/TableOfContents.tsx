/**
 * Table of Contents component derived from markdown headings.
 * Direct port from pb-reloaded/eventflow-designer — no external project deps.
 */
import { useEffect, useRef } from "react";

// Minimal className joiner (replaces the shadcn `cn` util not present here).
function cn(...classes: (string | boolean | undefined | null)[]): string {
  return classes.filter(Boolean).join(" ");
}

export interface TocHeading {
  id: string;
  text: string;
  level: number;
}

/**
 * Extract h1-h3 headings from raw markdown content.
 * Returns an array of heading objects with generated IDs.
 * Lines inside fenced code blocks are skipped.
 */
export function extractHeadings(markdown: string): TocHeading[] {
  if (!markdown) return [];

  const headings: TocHeading[] = [];
  const lines = markdown.split("\n");

  // Track fenced code blocks so `#` lines inside them are not treated as headings.
  let fenceMarker: string | null = null;

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1]![0]!; // ` or ~
      if (fenceMarker === null) {
        fenceMarker = marker;
      } else if (fenceMarker === marker) {
        fenceMarker = null;
      }
      continue;
    }

    if (fenceMarker !== null) continue;

    const match = line.match(/^(#{1,3})\s+(.+)$/);
    if (match) {
      const level = match[1]!.length;
      const text = match[2]!
        .replace(/\*\*(.+?)\*\*/g, "$1") // strip bold
        .replace(/\*(.+?)\*/g, "$1") // strip italic
        .replace(/`(.+?)`/g, "$1") // strip inline code
        .replace(/\[(.+?)\]\(.+?\)/g, "$1") // strip links, keep text
        .trim();

      const id = text
        .toLowerCase()
        .replace(/[^\w\s-]/g, "")
        .replace(/\s+/g, "-");

      headings.push({ id, text, level });
    }
  }

  return headings;
}

interface TableOfContentsProps {
  headings: TocHeading[];
  activeIndex: number;
  onHeadingClick: (heading: TocHeading) => void;
  className?: string;
}

export function TableOfContents({
  headings,
  activeIndex,
  onHeadingClick,
  className,
}: TableOfContentsProps) {
  const activeRef = useRef<HTMLButtonElement>(null);

  // Scroll active item into view within the ToC panel.
  useEffect(() => {
    if (activeRef.current) {
      activeRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activeIndex]);

  if (headings.length === 0) {
    return (
      <div className={cn("toc-panel", className)}>
        <h4 className="toc-title">On this page</h4>
        <p className="toc-empty">No headings yet.</p>
        <p className="toc-empty-hint">
          Add headings with <code>#</code>, <code>##</code>, or{" "}
          <code>###</code> in your markdown.
        </p>
      </div>
    );
  }

  return (
    <nav className={cn("toc-panel", className)} aria-label="Table of Contents">
      <h4 className="toc-title">On this page</h4>
      <ul className="toc-list">
        {headings.map((heading, index) => {
          const isActive = index === activeIndex;
          return (
            <li key={`${heading.id}-${index}`}>
              <button
                ref={isActive ? activeRef : undefined}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onHeadingClick(heading)}
                className={cn(
                  "toc-item",
                  isActive && "toc-item-active",
                  heading.level === 1 && "toc-l1",
                  heading.level === 2 && "toc-l2",
                  heading.level === 3 && "toc-l3",
                )}
                title={heading.text}
              >
                {heading.text}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
