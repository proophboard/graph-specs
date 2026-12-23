import type { TagConfig } from "../shared/types";

/**
 * Trigger of the tag autocomplete in the markdown editor: `#` followed immediately by one or
 * more word characters (`[A-Za-z_][A-Za-z0-9_]*`), where the `#` appears at the start of the
 * line, after whitespace, or after any non-word character that is not `#` itself (so `##` does
 * not trigger). The check is applied to the text from the start of the current line up to the
 * cursor, so a `#tag` elsewhere in the document never opens the popup. The query stops at any
 * whitespace or markdown-syntax character, so completing or typing away without picking closes
 * the popup naturally.
 *
 * The pattern requires at least one character after `#` so a bare `#` with no letter typed yet
 * does not open the popup — this avoids spurious popups when users write Markdown headings (`## `).
 */
const TRIGGER = /(?:^|(?<=[^A-Za-z0-9_#]))#([A-Za-z_][A-Za-z0-9_]*)$/;

export interface TagTrigger {
  /** The characters typed after `#`, untrimmed. */
  query: string;
  /** 0-based index of the `#` in the text before the cursor. */
  start: number;
}

export function parseTagTrigger(textUntilCursor: string): TagTrigger | null {
  const m = TRIGGER.exec(textUntilCursor);
  if (!m) return null;
  const hashIndex = m.index + m[0].indexOf("#");
  return { query: m[1] ?? "", start: hashIndex };
}

export interface TagQueryResult {
  /** Tags matching the query prefix, case-insensitive. */
  items: (TagConfig & { file: string })[];
}

/**
 * Returns configured tags whose name starts with the query (case-insensitive prefix match).
 * An empty query returns all tags. The result is bounded by `limit`.
 */
export function queryTags(
  tags: readonly (TagConfig & { file: string })[],
  query: string,
  limit = 50,
): TagQueryResult {
  const q = query.toLowerCase();
  const items = (q === "" ? tags : tags.filter((t) => t.name.toLowerCase().startsWith(q))).slice(0, limit);
  return { items };
}
