/**
 * template-binding — pure, dependency-free helpers for the artifact type
 * template feature.
 *
 * A template is an optional file stored next to the artifact type JSON as
 * `<specsRoot>/types/<kebab-name>.template.md`. It may contain:
 *
 *   - `%% instruction %%` — a fill placeholder the user/agent must replace.
 *   - `%%optional%% ... %%endoptional%%` — an optional region: include in full
 *     or omit entirely.
 *   - Literal text (headings, labels) that must survive in every edit.
 *
 * Unlike pb-reloaded, pb-gdd does NOT inject a binding marker into artifact
 * markdown. The association is implicit: a type has a template → all its
 * artifacts are validated against it. This keeps artifact files clean.
 *
 * These functions are intentionally free of any import so they can run in both
 * Node.js (server/CLI) and in the browser (Vite/React). Do not add imports.
 */

/** Delimiter used for placeholders and region markers in template content. */
export const PLACEHOLDER_DELIMITER = "%%";

/** Matches any placeholder/region marker: %% ... %% (non-greedy). */
const PLACEHOLDER_RE = /%%([\s\S]*?)%%/g;

// ───────────────────────── Placeholder helpers ────────────────────────────

/**
 * True when the template content contains at least one placeholder or region
 * marker (`%% ... %%`). A template without placeholders is boilerplate text
 * that is applied to new artifacts as-is.
 */
export function templateHasPlaceholders(templateContent: string): boolean {
  if (!templateContent) return false;
  PLACEHOLDER_RE.lastIndex = 0;
  return PLACEHOLDER_RE.test(templateContent);
}

// ───────────────────────── Template tokenization ──────────────────────────

type Token =
  | { kind: "literal"; text: string }
  | { kind: "placeholder"; instruction: string }
  | { kind: "optional-open" }
  | { kind: "optional-close" };

const OPTIONAL_OPEN_RE = /^optional\b/i;
const OPTIONAL_CLOSE_RE = /^endoptional\b/i;

/**
 * Tokenize a template into literal segments and markers. A marker whose inner
 * text starts with `optional` / `endoptional` is treated as a region boundary;
 * every other marker is a fill placeholder.
 *
 * Throws on an unbalanced `%%` count so template authors get an early, clear
 * error rather than silent mis-parsing.
 */
export function tokenizeTemplate(template: string): Token[] {
  const markerCount = (template.match(/%%/g) ?? []).length;
  if (markerCount % 2 !== 0) {
    throw new Error(
      `Template has an unbalanced number of "%%" markers (${markerCount}). ` +
        `Every placeholder must be opened and closed with "%%".`,
    );
  }

  const tokens: Token[] = [];
  let lastIndex = 0;
  PLACEHOLDER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = PLACEHOLDER_RE.exec(template)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: "literal", text: template.slice(lastIndex, match.index) });
    }
    const inner = match[1]!.trim();
    if (OPTIONAL_OPEN_RE.test(inner)) {
      tokens.push({ kind: "optional-open" });
    } else if (OPTIONAL_CLOSE_RE.test(inner)) {
      tokens.push({ kind: "optional-close" });
    } else {
      tokens.push({ kind: "placeholder", instruction: inner });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < template.length) {
    tokens.push({ kind: "literal", text: template.slice(lastIndex) });
  }

  return tokens;
}

// ───────────────────────── Validation ─────────────────────────────────────

export interface ValidationResult {
  ok: boolean;
  /** Human/agent-facing error lines. Empty when ok. */
  errors: string[];
}

/**
 * Normalize content for literal comparison: collapse runs of whitespace
 * within a literal to a single space and trim. This makes validation tolerant
 * of blank lines and indentation differences while still requiring the literal
 * text (headings, labels) to be present verbatim and in order.
 */
function normalizeForMatch(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * First non-empty line of a literal fragment, normalized. Used as the
 * "presence key" for an optional region: if this line is present in the
 * submission, the region is considered opted-in and all of its literals must
 * then be present.
 */
function firstLineKey(text: string): string {
  for (const line of text.split("\n")) {
    const normalized = normalizeForMatch(line);
    if (normalized) return normalized;
  }
  return "";
}

interface OptionalGroup {
  /**
   * Presence key — the first line of the region's leading literal (e.g. a
   * section heading). If this appears in the submission, the region is present.
   */
  presenceKey: string;
  /** All ordered literal fragments inside the region (normalized, non-empty). */
  literals: string[];
}

interface ValidationPlan {
  /** Ordered sequence of required literal fragments (non-empty, normalized). */
  requiredLiterals: string[];
  /** Optional regions, each all-or-nothing and keyed on a presence line. */
  optionalGroups: OptionalGroup[];
}

function buildPlan(tokens: Token[]): ValidationPlan {
  const requiredLiterals: string[] = [];
  const optionalGroups: OptionalGroup[] = [];

  let depth = 0;
  let currentLiterals: string[] | null = null;
  let currentPresenceKey = "";

  for (const token of tokens) {
    if (token.kind === "optional-open") {
      depth++;
      if (depth === 1) {
        currentLiterals = [];
        currentPresenceKey = "";
      }
      continue;
    }
    if (token.kind === "optional-close") {
      if (depth === 1 && currentLiterals) {
        if (currentLiterals.length > 0) {
          optionalGroups.push({ presenceKey: currentPresenceKey, literals: currentLiterals });
        }
        currentLiterals = null;
        currentPresenceKey = "";
      }
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (token.kind === "literal") {
      const normalized = normalizeForMatch(token.text);
      if (!normalized) continue;
      if (depth > 0 && currentLiterals) {
        if (currentLiterals.length === 0) {
          // First literal of the region drives presence detection.
          currentPresenceKey = firstLineKey(token.text);
        }
        currentLiterals.push(normalized);
      } else {
        requiredLiterals.push(normalized);
      }
    }
    // placeholders contribute nothing to the literal plan
  }

  return { requiredLiterals, optionalGroups };
}

/**
 * Validate submitted content against a template.
 *
 * Rules:
 *  - Every required literal (headings and other fixed text outside optional
 *    regions) must appear in the submitted content, in order.
 *  - Each optional region is all-or-nothing: either every one of its literals
 *    is present (in order) or none are.
 *  - No `%%` placeholder markers may remain in the submitted content — a
 *    leftover marker means the user/agent skipped a section.
 *
 * The special case: if the submitted content equals the template verbatim
 * (i.e. it was just applied to a new artifact with no edits), it is always
 * valid. This lets a new artifact be saved immediately after template
 * application, without requiring all placeholders to be filled first.
 *
 * Returns `{ ok, errors }`. Errors are phrased to tell an agent how to
 * recover.
 */
export function validateAgainstTemplate(
  templateContent: string,
  submittedContent: string,
): ValidationResult {
  // A fresh artifact with the template still intact always passes. The user
  // must start editing before placeholders are enforced.
  if (submittedContent.trim() === templateContent.trim()) {
    return { ok: true, errors: [] };
  }

  const errors: string[] = [];
  const body = submittedContent ?? "";

  // 1. Leftover placeholders are allowed — the user may fill them incrementally
  //    over multiple edits. But region markers (%%optional%% / %%endoptional%%)
  //    must be removed.
  const leftover = body.match(PLACEHOLDER_RE) ?? [];
  const leftoverRegionMarkers: string[] = [];
  for (const marker of leftover) {
    const inner = marker.replace(/^%%/, "").replace(/%%$/, "").trim();
    if (OPTIONAL_OPEN_RE.test(inner) || OPTIONAL_CLOSE_RE.test(inner)) {
      leftoverRegionMarkers.push(marker);
    }
    // Regular placeholders (%% field name %%) are ignored — they can remain.
  }
  if (leftoverRegionMarkers.length > 0) {
    const sample = leftoverRegionMarkers
      .slice(0, 3)
      .map((m) => `"${m.trim()}"`)
      .join(", ");
    errors.push(
      `Optional-region marker(s) must be removed: ${sample}. ` +
        `Do not keep the %%optional%% / %%endoptional%% wrappers — ` +
        `either include the section's content in full or omit it entirely.`,
    );
  }

  // Odd marker count in the submission (a half-deleted placeholder).
  const bodyMarkerCount = (body.match(/%%/g) ?? []).length;
  if (bodyMarkerCount % 2 !== 0) {
    errors.push(
      `Submitted content has an unbalanced "%%" marker. ` +
        `Remove stray "%%" sequences.`,
    );
  }

  let plan: ValidationPlan;
  try {
    plan = buildPlan(tokenizeTemplate(templateContent));
  } catch (e) {
    // A malformed template is not the user's fault; surface it clearly.
    return { ok: false, errors: [(e as Error).message] };
  }

  const haystack = normalizeForMatch(body);

  // 2. Required literals must appear in order.
  let cursor = 0;
  for (const literal of plan.requiredLiterals) {
    const found = haystack.indexOf(literal, cursor);
    if (found === -1) {
      errors.push(
        `Missing required text "${literal.slice(0, 60)}". ` +
          `Keep all template headings and fixed text verbatim and in order.`,
      );
      // Don't advance cursor; keep reporting subsequent misses relative to
      // the last successful match.
    } else {
      cursor = found + literal.length;
    }
  }

  // 3. Optional regions: all-or-nothing.
  for (const group of plan.optionalGroups) {
    const presenceIdx = group.presenceKey ? haystack.indexOf(group.presenceKey) : -1;
    if (presenceIdx === -1) continue; // region absent — allowed

    let groupCursor = 0;
    for (const literal of group.literals) {
      const found = haystack.indexOf(literal, groupCursor);
      if (found === -1) {
        errors.push(
          `Optional section "${group.presenceKey.slice(0, 40)}" is partially ` +
            `present: expected "${literal.slice(0, 40)}" was not found. Include ` +
            `the whole optional section or omit it entirely.`,
        );
        break;
      }
      groupCursor = found + literal.length;
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Extract all placeholder instructions from a template as a flat array.
 * Used by the UI to show a summary of what still needs to be filled.
 */
export function extractPlaceholders(templateContent: string): string[] {
  PLACEHOLDER_RE.lastIndex = 0;
  const result: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = PLACEHOLDER_RE.exec(templateContent)) !== null) {
    const inner = match[1]!.trim();
    if (!OPTIONAL_OPEN_RE.test(inner) && !OPTIONAL_CLOSE_RE.test(inner)) {
      result.push(inner);
    }
  }
  return result;
}
