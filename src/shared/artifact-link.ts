/** Escapes characters that would break out of markdown link text. */
export function escapeLinkText(text: string): string {
  return text.replace(/([\\[\]])/g, "\\$1");
}

/**
 * Markdown of an outgoing link to an artifact with an empty relationship label: `[Name](/artifacts/slug "-> ")`.
 * `cursor` is the offset inside `text` where the label goes (between "-> " and the closing quote).
 */
export function artifactLinkMarkdown(name: string, slug: string): { text: string; cursor: number } {
  const text = `[${escapeLinkText(name)}](/artifacts/${slug} "-> ")`;
  return { text, cursor: text.length - 2 };
}
