/**
 * Color palette of artifact types. A type stores a palette token like "blue-500", never a raw color.
 * Themes define what a token looks like (CSS variables `--type-blue-500` and `--type-blue-500-foreground`).
 * Shades follow MUI convention: 100 (lightest) → 900 (darkest). The CSS derives all shades automatically
 * from two per-hue base variables (`--type-<hue>-h` and `--type-<hue>-s`), so a custom theme only needs
 * to override those two vars to restyle an entire hue.
 */
export const TYPE_HUES = ["red", "orange", "amber", "green", "teal", "cyan", "blue", "violet", "pink", "gray"] as const;
export const TYPE_SHADES = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const;

export type TypeHue = (typeof TYPE_HUES)[number];
export type TypeShade = (typeof TYPE_SHADES)[number];
export type TypeColor = `${TypeHue}-${TypeShade}`;

export const TYPE_COLORS: readonly TypeColor[] = TYPE_HUES.flatMap((hue) =>
  TYPE_SHADES.map((shade) => `${hue}-${shade}` as TypeColor),
);

const TOKENS = new Set<string>(TYPE_COLORS);

export function isTypeColor(value: unknown): value is TypeColor {
  return typeof value === "string" && TOKENS.has(value);
}

/** CSS variable names of a token. */
export const typeColorVar = (color: string) => `--type-${color}`;
