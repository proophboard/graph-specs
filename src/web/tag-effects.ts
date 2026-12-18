import type { TagConfig, TagEffect } from "../shared/types";

export type TagConfigEntry = TagConfig & { file: string };

export interface TagEffectResult {
  /** The effective palette color token: may be overridden by a tag with the override-color effect. */
  effectiveColor: string;
  /** CSS class names to apply to the graph node element. */
  cssClasses: string[];
  /** CSS class names to apply to this artifact's edges. */
  edgeCssClasses: string[];
  /** All configured tags that have an icon, in markdown extraction order. */
  iconEntries: { name: string; icon: string; color: string }[];
}

const EFFECT_NODE_CLASSES: Partial<Record<TagEffect, string>> = {
  pulse: "tag-effect-pulse",
  dim: "tag-effect-dim",
  "outline-only": "tag-effect-outline-only",
};

const EFFECT_EDGE_CLASSES: Partial<Record<TagEffect, string>> = {
  "dashed-edges": "tag-effect-dashed-edges",
  "animated-edges": "tag-effect-animated-edges",
};

/**
 * Computes the effective visual properties for a graph node given its tags and their configs.
 *
 * Color override: last tag (in markdown extraction order) with `override-color` and a `color` wins.
 * Effects: all effects from all tags are collected; duplicates are dropped.
 * Icons: all configured tags that have an icon contribute an icon, in extraction order.
 */
export function resolveTagEffects(
  tags: string[],
  tagConfigFor: (name: string) => TagConfigEntry | undefined,
  defaultColor: string,
): TagEffectResult {
  let effectiveColor = defaultColor;
  const nodeClassSet = new Set<string>();
  const edgeClassSet = new Set<string>();
  const iconEntries: { name: string; icon: string; color: string }[] = [];

  for (const tag of tags) {
    const config = tagConfigFor(tag);
    if (!config) continue;

    for (const effect of config.effects ?? []) {
      if (effect === "override-color" && config.color) {
        effectiveColor = config.color;
      }
      const nodeClass = EFFECT_NODE_CLASSES[effect];
      if (nodeClass) nodeClassSet.add(nodeClass);

      const edgeClass = EFFECT_EDGE_CLASSES[effect];
      if (edgeClass) edgeClassSet.add(edgeClass);
    }

    if (config.icon) {
      iconEntries.push({ name: config.name, icon: config.icon, color: config.color ?? defaultColor });
    }
  }

  return {
    effectiveColor,
    cssClasses: [...nodeClassSet],
    edgeCssClasses: [...edgeClassSet],
    iconEntries,
  };
}
