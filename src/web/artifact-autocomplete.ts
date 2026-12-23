import type { ArtifactSummary, ArtifactType } from "../shared/types";
import { toKebabCase } from "../shared/kebab";

/**
 * Trigger of the artifact autocomplete in the markdown editor: `/a` (or more of `/artifacts`) at the start of the
 * line or after whitespace. After any prefix of `/artifacts` a query may follow (`/a interaction drag`,
 * `/art drag`, `/artifacts interaction drag`). Only the text from the start of the current line to the cursor is
 * checked, so a trigger elsewhere in the document never opens the popup.
 * `/artifacts/...` (an existing link target) is not a trigger. The query stops at characters of markdown syntax
 * (`/ [ ] ( ) " \``), so typing on after a trigger without picking eventually closes the popup.
 */
const TRIGGER = /(?:^|\s)(\/a(?:r(?:t(?:i(?:f(?:a(?:c(?:t(?:s)?)?)?)?)?)?)?)?)\s([^/[\]()"`]*)$|(?:^|\s)(\/a(?:r(?:t(?:i(?:f(?:a(?:c(?:t(?:s)?)?)?)?)?)?)?)?)$/;

export interface ArtifactTrigger {
  /** Everything typed after "/artifacts ", untrimmed. */
  query: string;
  /** 0-based index of the "/" in the text before the cursor. */
  start: number;
}

export function parseArtifactTrigger(textUntilCursor: string): ArtifactTrigger | null {
  const m = TRIGGER.exec(textUntilCursor);
  if (!m) return null;
  // m[1]+m[2]: prefix with space+query; m[3]: prefix with no query yet
  return { query: m[2] ?? "", start: m.index + m[0].indexOf("/a") };
}

const compact = (s: string) => toKebabCase(s).replace(/-/g, "");

export interface ArtifactQueryResult<T extends ArtifactType> {
  /** Types the first word selects (prefix match, spelling-insensitive). Empty: no type filter. */
  types: T[];
  /** The rest of the query, matched against names. */
  nameQuery: string;
  items: ArtifactSummary[];
}

/**
 * The first word of the query filters by type when it is the start of a type name ("inter" -> Interaction,
 * "readmodel" or "read-model" -> Read Model); the remaining words must all occur in the artifact name. If the first
 * word matches no type, every word is a name filter. Order: as given (the server sorts by slug).
 */
export function queryArtifacts<T extends ArtifactType>(
  artifacts: readonly ArtifactSummary[],
  types: readonly T[],
  query: string,
  limit = 50,
): ArtifactQueryResult<T> {
  const words = query.trim().split(/\s+/).filter(Boolean);
  let matchedTypes: T[] = [];
  let nameWords = words;
  if (words.length > 0) {
    const prefix = compact(words[0]!);
    matchedTypes = prefix === "" ? [] : types.filter((t) => compact(t.name).startsWith(prefix));
    if (matchedTypes.length > 0) nameWords = words.slice(1);
  }
  const typeKeys = new Set(matchedTypes.map((t) => toKebabCase(t.name)));
  const terms = nameWords.map((w) => w.toLowerCase());
  const items = artifacts
    .filter((a) => typeKeys.size === 0 || typeKeys.has(toKebabCase(a.type)))
    .filter((a) => terms.every((t) => a.name.toLowerCase().includes(t)))
    .slice(0, limit);
  return { types: matchedTypes, nameQuery: nameWords.join(" "), items };
}
