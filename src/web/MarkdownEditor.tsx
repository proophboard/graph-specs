import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import { createPortal } from "react-dom";
import { artifactLinkMarkdown } from "../shared/artifact-link";
import { ArtifactAutocomplete, type ArtifactAutocompleteHandle, type ArtifactPick } from "./ArtifactAutocomplete";
import { parseArtifactTrigger } from "./artifact-autocomplete";
import { TagAutocomplete, type TagAutocompleteHandle } from "./TagAutocomplete";
import { parseTagTrigger } from "./tag-autocomplete";
import type { TagConfig } from "../shared/types";
import { applyMonacoTheme, monaco } from "./monaco";
import { registerMarkdownWithEmbeddedLanguages } from "./markdownEmbeddedLanguage";
import { registerMarkdownListContinuation } from "./markdownListContinuation";
import { NewArtifactDialog } from "./NewArtifactDialog";
import { useTheme } from "./theme";

export interface MarkdownEditorProps {
  initialValue: string;
  /** 1-based line to put the cursor on when the editor opens. 0 means end of content. */
  line: number;
  /** Replaces the text when `n` changes (used to load the version from disk). */
  replacement: { n: number; text: string };
  onChange: (text: string) => void;
  onSave: () => void;
  onCancel?: () => void;
  /** Called when Ctrl+K is pressed — host opens the link insert dialog. */
  onLinkShortcut?: () => void;
}

export interface MarkdownEditorHandle {
  /** Jump the editor cursor to the given 1-based line and focus. */
  jumpToLine: (line: number) => void;
  /** Get the underlying Monaco editor instance (e.g. for ToC scroll-spy). */
  getEditor: () => monaco.editor.IStandaloneCodeEditor | null;
  /** Insert `before` + selected text + `after` at the current selection. */
  insertMarkdown: (before: string, after?: string) => void;
}

interface EditRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

interface PopupState {
  query: string;
  position: { top: number; left: number };
  /** The "/artifacts query" text, replaced by the link on pick. */
  range: EditRange;
}

/**
 * Monaco markdown editor (lazy-loaded by MarkdownPanel).
 *
 * Features added over the original PoC version:
 * - "markdown-embedded" language with syntax-highlighted fenced code blocks.
 * - Markdown list continuation (Enter / Tab / Shift+Tab).
 * - Keyboard shortcuts: Ctrl+B bold, Ctrl+I italic, Ctrl+K link dialog,
 *   Ctrl+Shift+C code block, Alt+T table.
 * - Exposes a handle (via forwardRef) so MarkdownPanel can jump to lines and
 *   wire up the ToC scroll-spy.
 */
const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor({ initialValue, line, replacement, onChange, onSave, onCancel, onLinkShortcut }, ref) {
    const host = useRef<HTMLDivElement>(null);
    const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
    const handlers = useRef({ onChange, onSave, onCancel, onLinkShortcut });
    handlers.current = { onChange, onSave, onCancel, onLinkShortcut };
    const { effective } = useTheme();

    const [popup, setPopup] = useState<PopupState | null>(null);
    const popupRef = useRef<ArtifactAutocompleteHandle | null>(null);
    const popupStateRef = useRef<PopupState | null>(null);
    const dismissedRef = useRef<string | null>(null);
    const [creating, setCreating] = useState<{ range: EditRange; name: string; type: string | undefined } | null>(null);
    const pendingLink = useRef<{ range: EditRange; name: string; slug: string } | null>(null);

    const [tagPopup, setTagPopup] = useState<PopupState | null>(null);
    const tagPopupRef = useRef<TagAutocompleteHandle | null>(null);
    const tagPopupStateRef = useRef<PopupState | null>(null);
    const tagDismissedRef = useRef<string | null>(null);

    useEffect(() => {
      popupStateRef.current = popup;
    }, [popup]);

    useEffect(() => {
      tagPopupStateRef.current = tagPopup;
    }, [tagPopup]);

    // --- Imperative handle ------------------------------------------------
    useImperativeHandle(ref, () => ({
      jumpToLine(targetLine: number) {
        const editor = editorRef.current;
        if (!editor) return;
        const model = editor.getModel();
        if (!model) return;
        const clamped = Math.min(Math.max(targetLine, 1), model.getLineCount());
        editor.setPosition({ lineNumber: clamped, column: 1 });
        editor.focus();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => editor.revealLineInCenter(clamped)),
        );
      },
      getEditor() {
        return editorRef.current;
      },
      insertMarkdown(before: string, after = "") {
        insertMarkdownInEditor(before, after);
      },
    }));

    // --- insertMarkdown helper (stable closure over editorRef) ------------
    const insertMarkdownInEditor = useCallback((before: string, after = "") => {
      const editor = editorRef.current;
      if (!editor) return;
      const selection = editor.getSelection();
      if (!selection) return;
      const model = editor.getModel();
      if (!model) return;
      const selectedText = model.getValueInRange(selection);
      const newText = before + selectedText + after;
      editor.executeEdits("", [{ range: selection, text: newText }]);
      // Place cursor after the inserted text (or inside the wrapping markers).
      const newEndCol = selection.startColumn + newText.length;
      editor.setPosition({ lineNumber: selection.startLineNumber, column: newEndCol });
      editor.focus();
    }, []);

    // --- Editor mount ------------------------------------------------------
    useEffect(() => {
      // Register the embedded-language tokenizer once (idempotent).
      registerMarkdownWithEmbeddedLanguages(monaco);

      const editor = monaco.editor.create(host.current!, {
        value: initialValue,
        language: "markdown-embedded",
        theme: applyMonacoTheme(effective),
        automaticLayout: true,
        wordWrap: "on",
        minimap: { enabled: false },
        lineNumbers: "on",
        scrollBeyondLastLine: false,
        renderLineHighlight: "line",
        fontSize: 13,
        fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
        padding: { top: 8, bottom: 8 },
        tabSize: 2,
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
        occurrencesHighlight: "off",
        links: false,
      });
      editorRef.current = editor;

      const model = editor.getModel()!;
      // line === 0 means "end of content"; any positive value is a 1-based line number.
      const lastLine = model.getLineCount();
      const target = line === 0 ? lastLine : Math.min(Math.max(line, 1), lastLine);
      editor.setPosition({ lineNumber: target, column: model.getLineMaxColumn(target) });
      editor.focus();
      requestAnimationFrame(() => requestAnimationFrame(() => editor.revealLineInCenter(target)));

      // List continuation (Enter / Tab / Shift+Tab on list lines).
      const disposeListContinuation = registerMarkdownListContinuation(editor);

      const subs: monaco.IDisposable[] = [];

      subs.push(editor.onDidChangeModelContent(() => handlers.current.onChange(editor.getValue())));

      // Ctrl+S — save.
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => handlers.current.onSave());

      // --- Formatting shortcuts -------------------------------------------
      subs.push(
        editor.onKeyDown((e) => {
          // Bold — Ctrl/Cmd+B
          if ((e.ctrlKey || e.metaKey) && e.keyCode === monaco.KeyCode.KeyB && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            e.browserEvent.preventDefault();
            insertMarkdownInEditor("**", "**");
            return;
          }
          // Italic — Ctrl/Cmd+I
          if ((e.ctrlKey || e.metaKey) && e.keyCode === monaco.KeyCode.KeyI && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            e.browserEvent.preventDefault();
            insertMarkdownInEditor("*", "*");
            return;
          }
          // Link dialog — Ctrl/Cmd+K
          if ((e.ctrlKey || e.metaKey) && e.keyCode === monaco.KeyCode.KeyK && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            e.browserEvent.preventDefault();
            handlers.current.onLinkShortcut?.();
            return;
          }
          // Code block — Ctrl/Cmd+Shift+C
          if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.keyCode === monaco.KeyCode.KeyC && !e.altKey) {
            e.preventDefault();
            e.browserEvent.preventDefault();
            insertMarkdownInEditor("```\n", "\n```");
            return;
          }
          // Table — Alt+T
          if (e.altKey && e.keyCode === monaco.KeyCode.KeyT && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
            e.preventDefault();
            e.browserEvent.preventDefault();
            insertMarkdownInEditor(
              "| Column 1 | Column 2 | Column 3 |\n|----------|----------|----------|\n| Cell 1   | Cell 2   | Cell 3   |\n",
            );
            return;
          }
          // Escape — cancel.
          if (e.keyCode === monaco.KeyCode.Escape && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
            if (handlers.current.onCancel) {
              e.preventDefault();
              e.browserEvent.preventDefault();
              handlers.current.onCancel();
              return;
            }
          }
        }),
      );

      // --- Artifact autocomplete -----------------------------------------
      subs.push(
        editor.onDidChangeModelContent(() => {
          const position = editor.getPosition();
          const m = editor.getModel();
          if (!position || !m) return;
          const textUntilPosition = m.getValueInRange({
            startLineNumber: position.lineNumber,
            startColumn: 1,
            endLineNumber: position.lineNumber,
            endColumn: position.column,
          });
          const trigger = parseArtifactTrigger(textUntilPosition);
          const key = trigger ? `${position.lineNumber}:${trigger.start}` : null;
          if (key !== dismissedRef.current) dismissedRef.current = null;
          if (!trigger || key === dismissedRef.current) {
            if (popupStateRef.current !== null) setPopup(null);
            return;
          }
          const cursorCoords = editor.getScrolledVisiblePosition(position);
          const editorDomNode = editor.getDomNode();
          if (!editorDomNode || !cursorCoords) return;
          const editorRect = editorDomNode.getBoundingClientRect();
          setPopup((prev) => {
            const next: PopupState = {
              query: trigger.query,
              position: {
                top: cursorCoords.top + editorRect.top + 20,
                left: cursorCoords.left + editorRect.left,
              },
              range: {
                startLineNumber: position.lineNumber,
                startColumn: trigger.start + 1,
                endLineNumber: position.lineNumber,
                endColumn: position.column,
              },
            };
            if (
              prev?.query === next.query &&
              prev.position.top === next.position.top &&
              prev.range.endColumn === next.range.endColumn
            ) {
              return prev;
            }
            return next;
          });
        }),
      );

      // --- Tag autocomplete ----------------------------------------------
      subs.push(
        editor.onDidChangeModelContent(() => {
          const position = editor.getPosition();
          const m = editor.getModel();
          if (!position || !m) return;
          const textUntilPosition = m.getValueInRange({
            startLineNumber: position.lineNumber,
            startColumn: 1,
            endLineNumber: position.lineNumber,
            endColumn: position.column,
          });
          const trigger = parseTagTrigger(textUntilPosition);
          const key = trigger ? `${position.lineNumber}:${trigger.start}` : null;
          if (key !== tagDismissedRef.current) tagDismissedRef.current = null;
          if (!trigger || key === tagDismissedRef.current) {
            if (tagPopupStateRef.current !== null) setTagPopup(null);
            return;
          }
          // Don't open the tag popup while the artifact popup is open.
          if (popupStateRef.current !== null) {
            if (tagPopupStateRef.current !== null) setTagPopup(null);
            return;
          }
          const cursorCoords = editor.getScrolledVisiblePosition(position);
          const editorDomNode = editor.getDomNode();
          if (!editorDomNode || !cursorCoords) return;
          const editorRect = editorDomNode.getBoundingClientRect();
          setTagPopup((prev) => {
            const next: PopupState = {
              query: trigger.query,
              position: {
                top: cursorCoords.top + editorRect.top + 20,
                left: cursorCoords.left + editorRect.left,
              },
              range: {
                startLineNumber: position.lineNumber,
                startColumn: trigger.start + 1,
                endLineNumber: position.lineNumber,
                endColumn: position.column,
              },
            };
            if (
              prev?.query === next.query &&
              prev.position.top === next.position.top &&
              prev.range.endColumn === next.range.endColumn
            ) {
              return prev;
            }
            return next;
          });
        }),
      );

      // Keyboard navigation while the autocomplete popup is open.
      subs.push(
        editor.onKeyDown((e) => {
          const handle = popupRef.current;
          if (popupStateRef.current === null || !handle) return;
          if (e.keyCode === monaco.KeyCode.Escape) {
            const { range } = popupStateRef.current;
            dismissedRef.current = `${range.startLineNumber}:${range.startColumn - 1}`;
            setPopup(null);
            e.preventDefault();
            e.stopPropagation();
            e.browserEvent.stopImmediatePropagation();
          } else if (e.keyCode === monaco.KeyCode.UpArrow) {
            e.preventDefault();
            e.stopPropagation();
            const idx = handle.getSelectedIndex();
            const count = handle.getFilteredCount();
            if (count > 0) handle.setSelectedIndex(idx > 0 ? idx - 1 : count - 1);
          } else if (e.keyCode === monaco.KeyCode.DownArrow) {
            e.preventDefault();
            e.stopPropagation();
            const idx = handle.getSelectedIndex();
            const count = handle.getFilteredCount();
            if (count > 0) handle.setSelectedIndex((idx + 1) % count);
          } else if (e.keyCode === monaco.KeyCode.Enter) {
            e.preventDefault();
            e.stopPropagation();
            handle.selectCurrent();
          }
        }),
      );

      // Keyboard navigation while the tag autocomplete popup is open.
      subs.push(
        editor.onKeyDown((e) => {
          const handle = tagPopupRef.current;
          if (tagPopupStateRef.current === null || !handle) return;
          if (e.keyCode === monaco.KeyCode.Escape) {
            const { range } = tagPopupStateRef.current;
            tagDismissedRef.current = `${range.startLineNumber}:${range.startColumn - 1}`;
            setTagPopup(null);
            e.preventDefault();
            e.stopPropagation();
            e.browserEvent.stopImmediatePropagation();
          } else if (e.keyCode === monaco.KeyCode.UpArrow) {
            e.preventDefault();
            e.stopPropagation();
            const idx = handle.getSelectedIndex();
            const count = handle.getFilteredCount();
            if (count > 0) handle.setSelectedIndex(idx > 0 ? idx - 1 : count - 1);
          } else if (e.keyCode === monaco.KeyCode.DownArrow) {
            e.preventDefault();
            e.stopPropagation();
            const idx = handle.getSelectedIndex();
            const count = handle.getFilteredCount();
            if (count > 0) handle.setSelectedIndex((idx + 1) % count);
          } else if (e.keyCode === monaco.KeyCode.Enter) {
            e.preventDefault();
            e.stopPropagation();
            handle.selectCurrent();
          }
        }),
      );

      subs.push(editor.onDidBlurEditorWidget(() => setPopup(null)));
      subs.push(editor.onDidBlurEditorWidget(() => setTagPopup(null)));

      return () => {
        disposeListContinuation();
        subs.forEach((s) => s.dispose());
        editor.dispose();
        editorRef.current = null;
      };
      // Created once per mount; later changes arrive through effects below.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      applyMonacoTheme(effective);
    }, [effective]);

    useEffect(() => {
      const editor = editorRef.current;
      if (replacement.n > 0 && editor && editor.getValue() !== replacement.text) {
        editor.setValue(replacement.text);
      }
    }, [replacement]);

    // --- Artifact link insertion ------------------------------------------
    const insertLink = useCallback((range: EditRange, name: string, slug: string) => {
      const editor = editorRef.current;
      const model = editor?.getModel();
      if (!editor || !model) return;
      const link = artifactLinkMarkdown(name, slug);
      model.applyEdits([
        {
          range: new monaco.Range(range.startLineNumber, range.startColumn, range.endLineNumber, range.endColumn),
          text: link.text,
        },
      ]);
      editor.focus();
      editor.setPosition({ lineNumber: range.startLineNumber, column: range.startColumn + link.cursor });
    }, []);

    useEffect(() => {
      if (creating || !pendingLink.current) return;
      const { range, name, slug } = pendingLink.current;
      pendingLink.current = null;
      const frame = requestAnimationFrame(() => insertLink(range, name, slug));
      return () => cancelAnimationFrame(frame);
    }, [creating, insertLink]);

    const handleSelect = useCallback(
      (pick: ArtifactPick) => {
        const state = popupStateRef.current;
        if (!state) return;
        setPopup(null);
        if (pick.kind === "artifact") insertLink(state.range, pick.artifact.name, pick.artifact.slug);
        else setCreating({ range: state.range, name: pick.name, type: pick.type });
      },
      [insertLink],
    );

    const handleTagSelect = useCallback((tag: TagConfig & { file: string }) => {
      const state = tagPopupStateRef.current;
      if (!state) return;
      // Dismiss before the edit: applyEdits fires onDidChangeModelContent, which
      // would otherwise re-detect the completed tag and immediately reopen the popup.
      tagDismissedRef.current = `${state.range.startLineNumber}:${state.range.startColumn - 1}`;
      setTagPopup(null);
      const editor = editorRef.current;
      const model = editor?.getModel();
      if (!editor || !model) return;
      // Replace everything from the `#` to the cursor with `#TagName`.
      model.applyEdits([
        {
          range: new monaco.Range(
            state.range.startLineNumber,
            state.range.startColumn,
            state.range.endLineNumber,
            state.range.endColumn,
          ),
          text: `#${tag.name}`,
        },
      ]);
      editor.focus();
      // Place cursor right after the inserted tag.
      editor.setPosition({
        lineNumber: state.range.startLineNumber,
        column: state.range.startColumn + 1 + tag.name.length,
      });
    }, []);

    return (
      <>
        <div className="md-editor" ref={host} aria-label="Markdown editor" />
        {popup &&
          createPortal(
            <ArtifactAutocomplete
              ref={popupRef}
              query={popup.query}
              position={popup.position}
              onSelect={handleSelect}
            />,
            document.body,
          )}
        {tagPopup &&
          createPortal(
            <TagAutocomplete
              ref={tagPopupRef}
              query={tagPopup.query}
              position={tagPopup.position}
              onSelect={handleTagSelect}
            />,
            document.body,
          )}
        {creating && (
          <NewArtifactDialog
            initialName={creating.name}
            initialType={creating.type}
            onCreated={(artifact) => {
              pendingLink.current = { range: creating.range, name: artifact.name, slug: artifact.slug };
            }}
            onClose={() => {
              setCreating(null);
              if (!pendingLink.current) requestAnimationFrame(() => editorRef.current?.focus());
            }}
          />
        )}
      </>
    );
  },
);

export default MarkdownEditor;
