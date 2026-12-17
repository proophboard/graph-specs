/**
 * Loads Monaco from the bundle (never from a CDN, the tool has to work offline), with only what a markdown editor
 * needs: the core editor, the markdown language and a few editing features. Imported lazily by MarkdownPanel,
 * so the editor is only downloaded when someone edits.
 */
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import * as monaco from "monaco-editor/editor/editor.api.js";
import "../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css";
import "monaco-editor/editor/browser/coreCommands.js";
import "monaco-editor/editor/browser/widget/codeEditor/codeEditorWidget.js";
import "monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js";
import "monaco-editor/editor/contrib/clipboard/browser/clipboard.js";
import "monaco-editor/editor/contrib/comment/browser/comment.js";
import "monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js";
import "monaco-editor/editor/contrib/cursorUndo/browser/cursorUndo.js";
import "monaco-editor/editor/contrib/find/browser/findController.js";
import "monaco-editor/editor/contrib/indentation/browser/indentation.js";
import "monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js";
import "monaco-editor/editor/contrib/multicursor/browser/multicursor.js";
import "monaco-editor/editor/contrib/smartSelect/browser/smartSelect.js";
import "monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js";
import "monaco-editor/languages/definitions/markdown/register.js";
import type { EffectiveTheme } from "./theme";

(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

/** Reads a theme variable (HSL triple) and returns it as #rrggbb, which is what Monaco wants. */
function cssColor(name: string, fallback: string): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const m = /^(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/.exec(raw);
  if (!m) return fallback;
  const h = Number(m[1]);
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const hex = (x: number) => Math.round(x * 255).toString(16).padStart(2, "0");
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

/** Defines (or redefines) the editor theme from the current CSS variables, and activates it. */
export function applyMonacoTheme(theme: EffectiveTheme): string {
  const name = `graph-specs-${theme}`;
  const dark = theme === "dark";
  monaco.editor.defineTheme(name, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": cssColor("--field", dark ? "#16181d" : "#ffffff"),
      "editor.foreground": cssColor("--foreground", dark ? "#e4e5e7" : "#2f333a"),
      "editorLineNumber.foreground": cssColor("--muted-foreground", "#888888"),
      "editor.lineHighlightBackground": cssColor("--accent", dark ? "#33373e" : "#dcdfe4") + "55",
      "editorWidget.background": cssColor("--popover", dark ? "#262a31" : "#ffffff"),
      "editorWidget.border": cssColor("--border", "#cccccc"),
    },
  });
  monaco.editor.setTheme(name);
  return name;
}

export { monaco };
