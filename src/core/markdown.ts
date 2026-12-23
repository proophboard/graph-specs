/** Small, dependency-free helpers for artifact markdown: frontmatter and artifact links. */

export interface Frontmatter {
  /** Values: JSON string, number, or JSON array/object (used by story step refs). */
  data: Record<string, unknown>;
  /** Markdown after the frontmatter block. */
  body: string;
}

/** Parses a flat `key: value` frontmatter block. Values: JSON string, number, JSON array/object, or plain text. */
export function splitFrontmatter(text: string): Frontmatter {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return { data: {}, body: text };
  const data: Record<string, unknown> = {};
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/.exec(line);
    if (!kv) continue;
    const raw = (kv[2] ?? "").trim();
    let value: unknown = raw;
    if (raw.startsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === "string") value = parsed;
      } catch {
        /* keep raw */
      }
    } else if (/^[[{]/.test(raw)) {
      // Structured value (story step refs). Single-line JSON only; keeps the
      // parser dependency-free. Values that fail to parse stay as raw text.
      try {
        value = JSON.parse(raw);
      } catch {
        /* keep raw */
      }
    } else if (/^\d+$/.test(raw)) {
      value = Number(raw);
    } else if (raw === "true") {
      value = true;
    } else if (raw === "false") {
      value = false;
    } else if (/^'.*'$/.test(raw)) {
      value = raw.slice(1, -1);
    }
    data[kv[1] as string] = value;
  }
  return { data, body: text.slice(match[0].length).replace(/^\r?\n/, "") };
}

/** The frontmatter block including its closing line, exactly as written; "" if there is none. */
export function frontmatterBlock(text: string): string {
  return /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)?.[0] ?? "";
}

export interface ParsedLink {
  /** Slug of the linked artifact. */
  slug: string;
  /** "outgoing": this artifact -> linked. "incoming": linked -> this artifact (title starts with "<-"). */
  direction: "incoming" | "outgoing";
  label: string;
}

/**
 * Replaces fenced code blocks and inline code with spaces. The result has the same length and line
 * structure as the input, so match positions in it are valid positions in the original.
 */
function maskCode(markdown: string): string {
  const out: string[] = [];
  let fence: { char: string; length: number } | null = null;
  for (const line of markdown.split("\n")) {
    const blank = " ".repeat(line.length);
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t\r]*$/.exec(line);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) fence = null;
      out.push(blank);
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = { char: open[1]![0]!, length: open[1]!.length };
      out.push(blank);
      continue;
    }
    out.push(line.replace(/`[^`]*`/g, (m) => " ".repeat(m.length)));
  }
  return out.join("\n");
}

// [text](/artifacts/<slug> "title") -- groups: 1 text, 2 slug, 3 tail (optional title and the closing paren)
const ARTIFACT_LINK =
  /(?<!!)\[((?:\\.|[^\]\\])*)\]\(\/artifacts\/([a-z0-9]+(?:-[a-z0-9]+)*)((?:[ \t]+(?:"[^"]*"|'[^']*'))?[ \t]*\))/g;
const LINK_MID = "](/artifacts/";

interface LocatedLink {
  /** Range of the whole link in the scanned text. */
  start: number;
  end: number;
  text: string;
  textStart: number;
  slug: string;
  /** Everything after the slug: optional title and ")". */
  tail: string;
  title: string;
}

/** Finds artifact links outside of code. Positions refer to `markdown`; texts are taken from the original. */
function findArtifactLinks(markdown: string): LocatedLink[] {
  const links: LocatedLink[] = [];
  for (const m of maskCode(markdown).matchAll(ARTIFACT_LINK)) {
    const start = m.index as number;
    const end = start + m[0].length;
    const text = markdown.slice(start + 1, start + 1 + (m[1] as string).length);
    const slug = m[2] as string;
    const tailStart = start + 1 + text.length + LINK_MID.length + slug.length;
    const tail = markdown.slice(tailStart, end);
    const t = /^[ \t]+(?:"([^"]*)"|'([^']*)')/.exec(tail);
    links.push({ start, end, text, textStart: start + 1, slug, tail, title: (t?.[1] ?? t?.[2] ?? "").trim() });
  }
  return links;
}

/**
 * Extracts links to artifacts: `[Text](/artifacts/<slug> "-> label")`.
 * Title: `-> label` or just `label` = outgoing, `<- label` = incoming. Images and code are ignored.
 */
export function extractArtifactLinks(markdown: string): ParsedLink[] {
  return findArtifactLinks(markdown).map((l) => {
    const arrow = /^(->|<-)\s*([\s\S]*)$/.exec(l.title);
    return {
      slug: l.slug,
      direction: arrow?.[1] === "<-" ? "incoming" : "outgoing",
      label: (arrow ? arrow[2]! : l.title).trim(),
    };
  });
}

export { escapeLinkText } from "../shared/artifact-link.js";

// #Word — the # must NOT be preceded by a word character (avoids matching inside tokens like "foo#bar").
// The tag body is one or more word characters starting with a letter or underscore (excludes pure-digit tags).
const HASHTAG = /(?<![A-Za-z0-9_])#([A-Za-z_][A-Za-z0-9_]*)/g;

/**
 * Extracts hashtag names from markdown outside fenced code blocks and inline code.
 * Returns deduplicated tag names (without the `#`), preserving the first-seen casing.
 * `#HotSpot` and `#hotspot` are treated as the same tag; the first occurrence's casing wins.
 */
export function extractTags(markdown: string): string[] {
  const seen = new Map<string, string>(); // lowercase key → original-cased value
  for (const m of maskCode(markdown).matchAll(HASHTAG)) {
    const name = m[1] as string;
    const key = name.toLowerCase();
    if (!seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()];
}

export interface LinkRewrite {
  text: string;
  slug: string;
}

/**
 * Rewrites artifact links outside of code and frontmatter. `fn` gets the text and slug of each link and returns
 * the replacement, or null to keep it. Titles, spacing and everything that is not a rewritten link stay
 * byte-for-byte identical.
 */
export function rewriteArtifactLinks(
  markdown: string,
  fn: (link: LinkRewrite) => LinkRewrite | null,
): { markdown: string; changed: number } {
  const { body } = splitFrontmatter(markdown);
  const head = markdown.slice(0, markdown.length - body.length);
  let out = "";
  let last = 0;
  let changed = 0;
  for (const l of findArtifactLinks(body)) {
    const r = fn({ text: l.text, slug: l.slug });
    if (!r || (r.text === l.text && r.slug === l.slug)) continue;
    out += body.slice(last, l.textStart) + r.text + LINK_MID + r.slug + l.tail;
    last = l.end;
    changed++;
  }
  return { markdown: head + out + body.slice(last), changed };
}

/**
 * Sets frontmatter values (JSON-quoted strings), keeping all other lines as they are. Adds missing keys.
 * Creates a frontmatter block (with `version`) if the text has none.
 */
export function updateFrontmatter(text: string, updates: Record<string, string>, version: number): string {
  const m = /^(---[ \t]*\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/.exec(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = m ? (m[2] as string).split(/\r?\n/) : Object.keys(updates).map(() => "");
  if (!m) lines.length = 0;
  for (const [key, value] of Object.entries(updates)) {
    const line = `${key}: ${JSON.stringify(value)}`;
    const i = lines.findIndex((l) => l.startsWith(`${key}:`));
    if (i >= 0) lines[i] = line;
    else lines.push(line);
  }
  if (m) return m[1] + lines.join(eol) + m[3] + text.slice(m[0].length);
  lines.push(`version: ${version}`);
  return `---${eol}${lines.join(eol)}${eol}---${eol}${text === "" ? "" : eol + text}`;
}
