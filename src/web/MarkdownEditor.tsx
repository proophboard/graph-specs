import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { artifactLinkMarkdown } from "../shared/artifact-link";
import { ArtifactAutocomplete, type ArtifactAutocompleteHandle, type ArtifactPick } from "./ArtifactAutocomplete";
import { parseArtifactTrigger } from "./artifact-autocomplete";
import { applyMonacoTheme, monaco } from "./monaco";
import { NewArtifactDialog } from "./NewArtifactDialog";
import { useTheme } from "./theme";

export interface MarkdownEditorProps {
  initialValue: string;
  /** 1-based line to put the cursor on when the editor opens. */
  line: number;
  /** Replaces the text when `n` changes (used to load the version from disk). */
  replacement: { n: number; text: string };
  onChange: (text: string) => void;
  onSave: () => void;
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
 * Monaco, markdown mode. Lazy loaded (see MarkdownPanel), because Monaco is big.
 *
 * Artifact autocomplete: the same mechanism as prooph board's @mention / ::: element autocomplete
 * (RightSidebarContent): a React popup instead of Monaco's suggest widget. On every content change the text from
 * the start of the current line to the cursor is matched against the trigger; the editor's onKeyDown forwards
 * arrows / Enter / Escape to the popup while it is open; blur closes it.
 */
export default function MarkdownEditor({ initialValue, line, replacement, onChange, onSave }: MarkdownEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const handlers = useRef({ onChange, onSave });
  handlers.current = { onChange, onSave };
  const { effective } = useTheme();

  const [popup, setPopup] = useState<PopupState | null>(null);
  const popupRef = useRef<ArtifactAutocompleteHandle | null>(null);
  const popupStateRef = useRef<PopupState | null>(null);
  // Escape dismisses one trigger ("line:column" of its "/"); typing on does not reopen it, a new trigger does.
  const dismissedRef = useRef<string | null>(null);
  // "New artifact" from the popup: the dialog replaces the trigger range once the artifact exists.
  const [creating, setCreating] = useState<{ range: EditRange; name: string; type: string | undefined } | null>(null);
  // Link to insert once the create dialog has closed (while it is open, the editor is inert and cannot take focus).
  const pendingLink = useRef<{ range: EditRange; name: string; slug: string } | null>(null);

  useEffect(() => {
    popupStateRef.current = popup;
  }, [popup]);

  useEffect(() => {
    const editor = monaco.editor.create(host.current!, {
      value: initialValue,
      language: "markdown",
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
      // everything that needs a language service or hover widgets is off: this is a plain text editor
      quickSuggestions: false,
      suggestOnTriggerCharacters: false,
      occurrencesHighlight: "off",
      links: false,
    });
    editorRef.current = editor;
    const model = editor.getModel()!;
    const target = Math.min(Math.max(line, 1), model.getLineCount());
    editor.setPosition({ lineNumber: target, column: model.getLineMaxColumn(target) });
    editor.focus();
    // two frames: the first lets the layout settle, the second scrolls
    requestAnimationFrame(() => requestAnimationFrame(() => editor.revealLineInCenter(target)));

    const subs: monaco.IDisposable[] = [];
    subs.push(editor.onDidChangeModelContent(() => handlers.current.onChange(editor.getValue())));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => handlers.current.onSave());

    // Artifact autocomplete: only the current line up to the cursor decides.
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
          // Only update if something changed to avoid unnecessary re-renders
          if (prev?.query === next.query && prev.position.top === next.position.top && prev.range.endColumn === next.range.endColumn) {
            return prev;
          }
          return next;
        });
      }),
    );

    // Keyboard navigation while the popup is open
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

    // Close the popup when the editor loses focus
    subs.push(editor.onDidBlurEditorWidget(() => setPopup(null)));

    return () => {
      subs.forEach((s) => s.dispose());
      editor.dispose();
      editorRef.current = null;
    };
    // The editor is created once per mount; later changes arrive through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    applyMonacoTheme(effective);
  }, [effective]);

  useEffect(() => {
    const editor = editorRef.current;
    if (replacement.n > 0 && editor && editor.getValue() !== replacement.text) editor.setValue(replacement.text);
  }, [replacement]);

  /** Replaces `range` with a link to the artifact and puts the cursor into the (empty) relationship label. */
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

  // Runs after the commit that unmounted (and thereby closed) the dialog; one frame later the browser has finished
  // its own focus restoration, so our focus and cursor position stick.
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

  return (
    <>
      <div className="md-editor" ref={host} aria-label="Markdown editor" />
      {popup &&
        createPortal(
          <ArtifactAutocomplete ref={popupRef} query={popup.query} position={popup.position} onSelect={handleSelect} />,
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
}
