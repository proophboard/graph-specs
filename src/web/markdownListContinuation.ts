/**
 * Markdown list continuation + indent/dedent for Monaco Editor.
 *
 * ENTER behaviour
 * ───────────────
 * Continues the current list item on the next line:
 *   - Unordered  "- foo"     → "- "
 *   - Ordered    "3. foo"    → "4. "
 *   - Task       "- [ ] foo" → "- [ ] "  (always unchecked)
 *   Sub-lists are preserved: entering on "  - foo" continues "  - "
 *   Empty item (prefix only) → removes prefix and exits the list.
 *
 * TAB behaviour (cursor on a list line)
 * ───────────────────────────────────────
 * Indents the current list item by one level (adds INDENT spaces).
 * Ordered items reset to 1 at the new indent level (standard markdown).
 * Task items become "  - [ ] " at the new level.
 * Falls through to Monaco's default tab behaviour when not on a list line.
 *
 * SHIFT+TAB behaviour (cursor on a list line)
 * ─────────────────────────────────────────────
 * Dedents the current list item by one level (removes INDENT spaces).
 * Ordered items pick up the next number at the parent indent level by
 * scanning upward through the document.
 * Falls through to Monaco's default when not on a list line or already
 * at the root level.
 *
 * Call `registerMarkdownListContinuation(editor)` inside `onMount`.
 */

const INDENT = '  '; // 2 spaces per level (unordered lists)

// ─── Pattern helpers ────────────────────────────────────────────────────────

interface ListPattern {
  re: RegExp;
  /** Build the continuation prefix for the next item at the same level. */
  next: (m: RegExpMatchArray, model: any, lineNumber: number) => string;
  /** Build the prefix when dedenting (one level up). */
  dedented: (m: RegExpMatchArray, model: any, lineNumber: number) => string;
  /** Prefix to use when indenting (one level deeper). */
  indented: (m: RegExpMatchArray) => string;
  /** What remains after clearing an empty item (exits the list). */
  empty: (m: RegExpMatchArray) => string;
}

/** Scan upward from `lineNumber` to find what the next ordered number should
 *  be at `targetIndent` indent level. Returns 1 if nothing found. */
function nextOrderedNumber(model: any, lineNumber: number, targetIndent: string): number {
  for (let i = lineNumber; i >= 1; i--) {
    const line = model.getLineContent(i);
    const m = line.match(/^(\s*)(\d+)\.\s+/);
    if (!m) continue;
    if (m[1] === targetIndent) return parseInt(m[2], 10) + 1;
    // If we hit a shallower indent level stop scanning
    if (m[1].length < targetIndent.length) break;
  }
  return 1;
}

/** Build the unordered/task prefix to use after indenting one level. We
 *  inherit the bullet character of the deepest matching parent, defaulting
 *  to "-". For task lists we always use "- [ ] ". */
function indentedUnorderedPrefix(indent: string, bullet: string): string {
  return `${indent}${bullet} `;
}

const LIST_PATTERNS: ListPattern[] = [
  // Task list — most specific, must come first
  {
    re: /^(\s*)-\s+\[[x ]\]\s*/i,
    next: (m) => `${m[1]!}- [ ] `,
    dedented: (m) => {
      const newIndent = m[1]!.slice(INDENT.length);
      return `${newIndent}- [ ] `;
    },
    indented: (m) => `${m[1]!}${INDENT}- [ ] `,
    empty: (m) => m[1]!,
  },
  // Ordered list
  {
    re: /^(\s*)(\d+)\.\s+/,
    next: (m, model, lineNumber) => {
      const n = nextOrderedNumber(model, lineNumber, m[1]!);
      return `${m[1]!}${n}. `;
    },
    dedented: (m, model, lineNumber) => {
      const newIndent = m[1]!.slice(INDENT.length);
      const n = nextOrderedNumber(model, lineNumber, newIndent);
      return `${newIndent}${n}. `;
    },
    // Indent by the full width of the parent prefix (e.g. "1. " = 3 chars)
    // so remark/commonmark correctly recognises the child as a nested list.
    indented: (m) => `${m[1]!}${' '.repeat(m[0]!.length - m[1]!.length)}1. `,
    empty: (m) => m[1]!,
  },
  // Unordered list
  {
    re: /^(\s*)([-*+])\s+/,
    next: (m) => `${m[1]!}${m[2]!} `,
    dedented: (m) => {
      const newIndent = m[1]!.slice(INDENT.length);
      return `${newIndent}${m[2]!} `;
    },
    indented: (m) => indentedUnorderedPrefix(`${m[1]!}${INDENT}`, m[2]!),
    empty: (m) => m[1]!,
  },
];

function matchListLine(line: string): { pattern: ListPattern; match: RegExpMatchArray } | null {
  for (const pattern of LIST_PATTERNS) {
    const match = line.match(pattern.re);
    if (match) return { pattern, match };
  }
  return null;
}

// ─── Registration ────────────────────────────────────────────────────────────

export function registerMarkdownListContinuation(editor: any): () => void {
  const disposable = editor.onKeyDown((e: any) => {
    const isEnter = e.keyCode === 3;
    const isTab = e.keyCode === 2;
    if (!isEnter && !isTab) return;
    // We handle Enter (no modifiers) and Tab / Shift+Tab (no ctrl/meta/alt)
    if (isEnter && (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)) return;
    if (isTab && (e.ctrlKey || e.metaKey || e.altKey)) return;

    const model = editor.getModel();
    const selection = editor.getSelection();
    if (!model || !selection || !selection.isEmpty()) return;

    const lineNumber = selection.startLineNumber;
    const lineContent = model.getLineContent(lineNumber);
    const cursorCol = selection.startColumn; // 1-based

    const hit = matchListLine(lineContent);
    if (!hit) return; // not a list line — let Monaco handle it normally

    const { pattern, match } = hit;
    const prefix = match[0];
    const indent = match[1] as string; // leading whitespace

    // ── TAB: indent one level ──────────────────────────────────────────────
    if (isTab && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      const newPrefix = pattern.indented(match);
      editor.executeEdits('list-indent', [{
        range: {
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: prefix.length + 1,
        },
        text: newPrefix,
      }]);
      editor.setPosition({ lineNumber, column: newPrefix.length + 1 });
      return;
    }

    // ── SHIFT+TAB: dedent one level ────────────────────────────────────────
    if (isTab && e.shiftKey) {
      if (indent.length < INDENT.length) return; // already at root, fall through
      e.preventDefault();
      e.stopPropagation();
      const newPrefix = pattern.dedented(match, model, lineNumber);
      editor.executeEdits('list-dedent', [{
        range: {
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: prefix.length + 1,
        },
        text: newPrefix,
      }]);
      editor.setPosition({ lineNumber, column: newPrefix.length + 1 });
      return;
    }

    // ── ENTER ──────────────────────────────────────────────────────────────
    const textToCursor = lineContent.substring(0, cursorCol - 1);
    // Only act if the cursor is within or at the end of the prefix
    if (!textToCursor.match(pattern.re)) return;

    const restOfLine = lineContent.substring(cursorCol - 1);
    const isEmptyItem = lineContent.trim() === prefix.trim() && restOfLine === '';

    e.preventDefault();
    e.stopPropagation();

    if (isEmptyItem) {
      // Empty item → exit list (remove prefix, keep indent)
      const exitText = pattern.empty(match);
      editor.executeEdits('list-continuation', [{
        range: {
          startLineNumber: lineNumber,
          startColumn: 1,
          endLineNumber: lineNumber,
          endColumn: lineContent.length + 1,
        },
        text: exitText,
      }]);
      editor.setPosition({ lineNumber, column: exitText.length + 1 });
    } else {
      // Continue list on next line
      const nextPrefix = pattern.next(match, model, lineNumber);
      editor.executeEdits('list-continuation', [{
        range: {
          startLineNumber: lineNumber,
          startColumn: cursorCol,
          endLineNumber: lineNumber,
          endColumn: cursorCol,
        },
        text: '\n' + nextPrefix,
      }]);
      editor.setPosition({ lineNumber: lineNumber + 1, column: nextPrefix.length + 1 });
    }
  });

  return () => disposable.dispose();
}
