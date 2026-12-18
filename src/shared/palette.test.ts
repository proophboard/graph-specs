import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TYPE_COLORS, isTypeColor } from "./palette";

describe("palette", () => {
  it("validates tokens", () => {
    expect(isTypeColor("blue-500")).toBe(true);
    expect(isTypeColor("blue-2")).toBe(false);
    expect(isTypeColor("#fff")).toBe(false);
    expect(isTypeColor(undefined)).toBe(false);
  });

  it("palette.css defines every token (and its foreground) for light and dark", () => {
    const css = readFileSync(new URL("../web/palette.css", import.meta.url), "utf8");
    const [light, dark] = css.split(".dark {");
    expect(dark).toBeDefined();
    for (const token of TYPE_COLORS) {
      for (const [mode, block] of [["light", light], ["dark", dark]] as const) {
        expect(block, `${token} (${mode})`).toContain(`--type-${token}: `);
        expect(block, `${token}-foreground (${mode})`).toContain(`--type-${token}-foreground: `);
      }
    }
  });
});
