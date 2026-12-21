/**
 * Registers a custom Monaco language "markdown-embedded" that syntax-highlights
 * fenced code blocks with the embedded language's tokens.
 *
 * Stripped-down port from pb-reloaded/eventflow-designer — no JexlFlavouredJSON,
 * no custom code blocks, no Mermaid language registration, no JSON schema validation.
 */
import * as monaco from "monaco-editor/editor/editor.api.js";

type AliasMap = Record<string, string>;

const DEFAULT_ALIASES: AliasMap = {
  js: "javascript",
  ts: "typescript",
  jsx: "javascript",
  tsx: "typescript",
  yml: "yaml",
  shell: "shell",
  sh: "shell",
  bash: "shell",
  html: "html",
  css: "css",
  json: "json",
  md: "markdown",
};

/** One-time registration guard. */
let registered = false;

export interface MarkdownEmbeddedLanguageOptions {
  /** Additional language aliases merged on top of the defaults. */
  customAliases?: AliasMap;
}

/**
 * Build and apply the Monarch tokenizer rules for the given alias map.
 * Called once on first registration and can be called again if aliases change.
 */
function applyTokenizer(monacoInstance: typeof monaco, aliasMap: AliasMap) {
  const uniqueLanguages = [...new Set(Object.values(aliasMap))];

  // One embedded state per resolved language (e.g. codeblock_javascript).
  const embeddedStates: Record<string, Array<[RegExp, unknown]>> = {};
  for (const lang of uniqueLanguages) {
    embeddedStates[`codeblock_${lang}`] = [
      [/^```$/, { token: "delimiter.codeblock", next: "@pop", nextEmbedded: "@pop" }],
      [/.*$/, "" as unknown],
    ];
  }
  // Fallback state for unrecognised / plain fences.
  embeddedStates["codeblock_unknown"] = [
    [/^```$/, { token: "delimiter.codeblock", next: "@pop", nextEmbedded: "@pop" }],
    [/.*$/, "source.codeblock" as unknown],
  ];

  // One opening rule per alias.
  const codeBlockRules: Array<[RegExp, { token: string; next: string; nextEmbedded: string }]> = [];
  for (const [alias, resolvedLang] of Object.entries(aliasMap)) {
    codeBlockRules.push([
      new RegExp(`^\`\`\`(${alias})\\s*$`, "i"),
      { token: "delimiter.codeblock", next: `@codeblock_${resolvedLang}`, nextEmbedded: resolvedLang },
    ]);
  }
  // Generic unknown-language fence (``` with a word) and bare ``` fence.
  codeBlockRules.push([
    /^```\s*$/,
    { token: "delimiter.codeblock", next: "@codeblock_unknown", nextEmbedded: "plaintext" },
  ]);
  codeBlockRules.push([
    /^```(\w+)\s*$/,
    { token: "delimiter.codeblock", next: "@codeblock_unknown", nextEmbedded: "plaintext" },
  ]);

  monacoInstance.languages.setMonarchTokensProvider("markdown-embedded", {
    defaultToken: "",
    tokenPostfix: ".md",
    tokenizer: {
      root: [
        ...codeBlockRules,
        [/^#{1,6}\s.*$/, "keyword.header"],
        [/^\s*>+/, "comment.blockquote"],
        [/^\s*[*+-]\s/, "variable.list"],
        [/^\s*\d+\.\s/, "variable.list"],
        [/^(\s*[-*_]){3,}\s*$/, "delimiter.hr"],
        [/`[^`]+`/, "string.code"],
        [/(\*\*|__)(?![\s*])([^*_][\s\S]*?[^*_])?\1/, "strong"],
        [/(\*|_)(?![\s*])([^*_][\s\S]*?[^*_])?\1/, "emphasis"],
        [/~~[^~]+~~/, "meta.strikethrough"],
        [/\[[^\]]+\]\([^)]+\)/, "link"],
        [/!\[[^\]]*\]\([^)]+\)/, "link.image"],
        [/\[[^\]]+\]/, "link.reference"],
        [/<[^>]+>/, "tag.html"],
        [/[^`#>*_[\]!~<\n]+/, "text"],
        [/./, "text"],
      ],
      ...embeddedStates,
    },
  });
}

/**
 * Register (or update) the "markdown-embedded" Monaco language.
 * Safe to call multiple times — registration happens only once; the tokenizer
 * is updated on every call so alias changes take effect immediately.
 */
export function registerMarkdownWithEmbeddedLanguages(
  monacoInstance: typeof monaco,
  options: MarkdownEmbeddedLanguageOptions = {},
): string {
  const LANGUAGE_ID = "markdown-embedded";
  const aliasMap: AliasMap = { ...DEFAULT_ALIASES, ...(options.customAliases ?? {}) };

  if (!registered) {
    registered = true;

    monacoInstance.languages.register({ id: LANGUAGE_ID });

    monacoInstance.languages.setLanguageConfiguration(LANGUAGE_ID, {
      brackets: [
        ["{", "}"],
        ["[", "]"],
        ["(", ")"],
        ['"', '"'],
        ["'", "'"],
        ["`", "`"],
      ],
      autoClosingPairs: [
        { open: "{", close: "}" },
        { open: "[", close: "]" },
        { open: "(", close: ")" },
        { open: '"', close: '"', notIn: ["string"] },
        { open: "'", close: "'", notIn: ["string", "comment"] },
        { open: "`", close: "`", notIn: ["string", "comment"] },
      ],
      autoCloseBefore: ";:.,=}])>` \n\t",
      surroundingPairs: [
        { open: "{", close: "}" },
        { open: "[", close: "]" },
        { open: "(", close: ")" },
        { open: '"', close: '"' },
        { open: "'", close: "'" },
        { open: "`", close: "`" },
      ],
      folding: {
        markers: { start: /^###\s*region\b/, end: /^###\s*endregion\b/ },
      },
    });
  }

  applyTokenizer(monacoInstance, aliasMap);
  return LANGUAGE_ID;
}
