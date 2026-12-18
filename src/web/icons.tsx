import { memo, type CSSProperties, type ComponentType } from "react";
import * as lucide from "lucide-react";
import { isTypeColor } from "../shared/palette";
import { isIconName } from "../shared/icon-filter";
import {navigate} from "./route";

type IconComponent = ComponentType<{ size?: number | string; strokeWidth?: number; "aria-hidden"?: boolean }>;

// Type badges can show any icon on the first screen, so the whole set is part of the main bundle
// (about 280 kB gzipped). Splitting it into a lazy chunk would only add a flash of empty badges.
const NAMES = Object.keys(lucide).filter(isIconName).sort();

/** Names the icon picker offers: the same set the server accepts. */
export const useIconNames = (): string[] => NAMES;

export const LucideByName = memo(function LucideByName({ name, size = 18 }: { name: string; size?: number }) {
  const Icon = (lucide as unknown as Record<string, IconComponent | undefined>)[name];
  return Icon ? <Icon size={size} aria-hidden /> : <span style={{ width: size, height: size }} />;
});

/** Palette token to use for a type color. Unknown colors (e.g. a hand-edited file) fall back to gray. */
export const tokenOf = (color: string) => (isTypeColor(color) ? color : "gray-500");

/** Sets --c (vivid base) and --c-fg (text on a tint of it) for everything below the element. */
export const colorVars = (color: string): CSSProperties => {
  const token = tokenOf(color);
  // Hue is everything before the last dash: "blue-500" → "blue", "gray-500" → "gray".
  const hue = token.slice(0, token.lastIndexOf("-"));
  return { "--c": `var(--type-${token})`, "--c-fg": `var(--type-${hue}-text)` } as CSSProperties;
};

/** A type's icon on a tint of its color: same hue for background, border and glyph. */
export const TypeBadge = memo(function TypeBadge({ color, icon, size = 36 }: { color: string; icon: string; size?: number }) {
  return (
    <span className="badge" style={{ ...colorVars(color), width: size, height: size }}>
      <LucideByName name={icon} size={Math.round(size * 0.55)} />
    </span>
  );
});

/** The type's name as a pill in its color. */
export const TypeChip = memo(function TypeChip({ color, name }: { color: string; name: string }) {
  return (
    <span className="chip" style={colorVars(color)}>
      {name}
    </span>
  );
});

/**
 * A row of small tag icons, one per tag that has an icon configured.
 * Used in graph nodes to show multiple tag icons without a badge background.
 */
export const TagIcons = memo(function TagIcons({
  iconEntries,
  size = 14,
}: {
  iconEntries: { icon: string; color: string; name: string }[];
  size?: number;
}) {
  if (iconEntries.length === 0) return null;
  return (
    <span className="tag-icons" aria-hidden>
      {iconEntries.map((entry, i) => (
        <TagBadge name={entry.name}
                  color={entry.color}
                  icon={entry.icon}
                  size={13}
                  iconOnly={true}
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent("graph-specs:search", { detail: `#${entry.name}` }));
                  }}
        />
      ))}
    </span>
  );
});

/**
 * An inline `#Tag` badge for rendered markdown. Shows an optional icon and the tag name,
 * styled like a TypeChip but on the tag's color. Falls back to the neutral chip style
 * when no color is configured.
 */
export const TagBadge = memo(function TagBadge({
  name,
  color,
  icon,
  onClick,
  iconOnly,
  size = 12,
}: {
  name: string;
  color?: string;
  icon?: string;
  onClick?: () => void;
  iconOnly?: boolean;
  size?: number;
}) {
  return (
    <button
      type="button"
      className={`tag-badge${color ? " tag-badge--colored" : ""}`}
      style={color ? colorVars(color) : undefined}
      onClick={onClick}
    >
      {icon && <LucideByName name={icon} size={size} />}
      {!iconOnly && <>#{name}</>}
    </button>
  );
});

/** A clickable `#Tag` pill. Optionally styled in the tag's configured color. */
export const TagChip = memo(function TagChip({
  name,
  color,
  onClick,
}: {
  name: string;
  color?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={`tag-chip${color ? " tag-chip--colored" : ""}`}
      style={color ? colorVars(color) : undefined}
      onClick={onClick}
    >
      #{name}
    </button>
  );
});
