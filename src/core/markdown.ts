/** Small, dependency-free helpers for artifact markdown: frontmatter and artifact links. */

export interface Frontmatter {
  data: Record<string, string | number>;
  /** Markdown after the frontmatter block. */
  body: string;
}

/** Parses a flat `key: value` frontmatter block. Values: JSON string, number, or plain text. */
export function splitFrontmatter(text: string): Frontmatter {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return { data: {}, body: text };
  const data: Record<string, string | number> = {};
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/.exec(line);
    if (!kv) continue;
    const raw = (kv[2] ?? "").trim();
    let value: string | number = raw;
    if (raw.startsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === "string") value = parsed;
      } catch {
        /* keep raw */
      }
    } else if (/^\d+$/.test(raw)) {
      value = Number(raw);
    } else if (/^'.*'$/.test(raw)) {
      value = raw.slice(1, -1);
    }
    data[kv[1] as string] = value;
  }
  return { data, body: text.slice(match[0].length).replace(/^\r?\n/, "") };
}

export interface ParsedLink {
  /** Slug of the linked artifact. */
  slug: string;
  /** "outgoing": this artifact -> linked. "incoming": linked -> this artifact (title starts with "<-"). */
  direction: "incoming" | "outgoing";
  label: string;
}

/** Removes fenced code blocks and inline code so links inside them are ignored. */
function stripCode(markdown: string): string {
  const kept: string[] = [];
  let fence: { char: string; length: number } | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) fence = null;
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = { char: open[1]![0]!, length: open[1]!.length };
      continue;
    }
    kept.push(line.replace(/`[^`]*`/g, ""));
  }
  return kept.join("\n");
}

const ARTIFACT_LINK =
  /(?<!!)\[[^\]]*\]\(\/artifacts\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:[ \t]+(?:"([^"]*)"|'([^']*)'))?[ \t]*\)/g;

/**
 * Extracts links to artifacts: `[Text](/artifacts/<slug> "-> label")`.
 * Title: `-> label` or just `label` = outgoing, `<- label` = incoming. Images and code are ignored.
 */
export function extractArtifactLinks(markdown: string): ParsedLink[] {
  const links: ParsedLink[] = [];
  for (const m of stripCode(markdown).matchAll(ARTIFACT_LINK)) {
    const title = (m[2] ?? m[3] ?? "").trim();
    const arrow = /^(->|<-)\s*([\s\S]*)$/.exec(title);
    links.push({
      slug: m[1] as string,
      direction: arrow?.[1] === "<-" ? "incoming" : "outgoing",
      label: (arrow ? arrow[2]! : title).trim(),
    });
  }
  return links;
}
