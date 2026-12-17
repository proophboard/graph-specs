/**
 * Color palette of artifact types. A type stores a palette token like "blue-2", never a raw color.
 * Themes define what a token looks like (CSS variables `--type-blue-2` and `--type-blue-2-foreground`),
 * so a custom theme can adapt all type colors to its look and feel.
 * Shade 1 is the bright, glowing one, shade 2 the deeper, richer one.
 */
export const TYPE_HUES = ["red", "orange", "amber", "green", "teal", "cyan", "blue", "violet", "pink", "gray"] as const;
export const TYPE_SHADES = [1, 2] as const;

export type TypeHue = (typeof TYPE_HUES)[number];
export type TypeColor = `${TypeHue}-${(typeof TYPE_SHADES)[number]}`;

export const TYPE_COLORS: readonly TypeColor[] = TYPE_HUES.flatMap((hue) =>
  TYPE_SHADES.map((shade) => `${hue}-${shade}` as TypeColor),
);

const TOKENS = new Set<string>(TYPE_COLORS);

export function isTypeColor(value: unknown): value is TypeColor {
  return typeof value === "string" && TOKENS.has(value);
}

/** CSS variable names of a token. */
export const typeColorVar = (color: string) => `--type-${color}`;
