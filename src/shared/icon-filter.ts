/**
 * Which exports of lucide-react count as icon names. Must stay identical to the filter in
 * scripts/generate-icon-names.mjs (web.test.ts checks that), because the server validates icon names against
 * the generated list while the web icon picker offers what this filter lets through.
 */
export const isIconName = (key: string): boolean =>
  /^[A-Z]/.test(key) && !key.startsWith("Lucide") && !key.endsWith("Icon") && key !== "Icon";
