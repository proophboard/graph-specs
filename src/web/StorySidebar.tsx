/**
 * StorySidebar
 *
 * Right sidebar for StoryView. Shows the story name and description, edited
 * via the same Monaco-backed MarkdownPanel used for artifact specs. A header
 * menu offers a Remove Story action.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { MoreVertical, Trash2 } from "lucide-react";
import type { StoryDetail } from "../shared/types";
import { api, errorMessage } from "./api";
import { useData } from "./data";
import { MarkdownPanel, type MarkdownPanelHandle } from "./MarkdownPanel";
import { ConfirmDialog, MenuButton, MenuItem } from "./ui";
import { useToast } from "./toast";
import { useSidebarResize } from "./useSidebarResize";

export interface StorySidebarProps {
  story: StoryDetail;
  onDescriptionChange: (content: string) => void;
  onRemoved: () => void;
  /** Optional ref to control the description MarkdownPanel (e.g. Ctrl+D shortcut). */
  panelRef?: React.RefObject<MarkdownPanelHandle | null>;
  /** Called on Escape inside the sidebar to return focus to the story graph. */
  onFocusGraph?: () => void;
}

export function StorySidebar({ story, onDescriptionChange, onRemoved, panelRef: externalPanelRef, onFocusGraph }: StorySidebarProps) {
  const { tagConfigFor, bySlug } = useData();
  const toast = useToast();
  const internalPanelRef = useRef<MarkdownPanelHandle>(null);
  const panelRef = externalPanelRef ?? internalPanelRef;
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const { width, resizing, onMouseDown } = useSidebarResize();

  // Esc inside the sidebar (but not inside a dialog or Monaco) returns focus to the graph.
  useEffect(() => {
    if (!onFocusGraph) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const active = document.activeElement as HTMLElement | null;
      if (active?.closest?.(".story-graph")) return;
      const tag = active?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (active?.closest?.("dialog, .md-editor")) return;
      onFocusGraph();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onFocusGraph]);

  // Reset the panel when switching to a different story.
  useEffect(() => {
    panelRef.current?.reset(story.content);
  }, [story.id]); // intentionally only story.id — not story.content, so an external ws refresh doesn't clobber an open edit

  const handleSave = useCallback(
    async (text: string) => {
      await api.changeStoryDescription({ id: story.id, content: text });
      onDescriptionChange(text);
    },
    [story.id, onDescriptionChange],
  );

  const handleRemove = useCallback(async () => {
    setRemoveBusy(true);
    try {
      await api.removeStory({ id: story.id });
      onRemoved();
    } catch (err) {
      toast.error(errorMessage(err));
      setRemoveBusy(false);
      setConfirmRemove(false);
    }
  }, [story.id, onRemoved, toast]);

  return (
    <aside className="sidebar story-sidebar" style={{ width }}>
      <div
        className={`sidebar-resize-handle${resizing ? " active" : ""}`}
        onMouseDown={onMouseDown}
        aria-hidden
      />
      <div className="sidebar-header">
        <div className="sidebar-header-title">
          <span className="story-sidebar-category">{story.category}</span>
          <h2 className="story-sidebar-name">{story.name}</h2>
        </div>
        <MenuButton label="Story actions" icon={<MoreVertical size={18} />}>
          {(close) => (
            <MenuItem
              icon={<Trash2 size={16} />}
              label="Remove story"
              onSelect={() => { close(); setConfirmRemove(true); }}
            />
          )}
        </MenuButton>
      </div>

      <div className="sidebar-body story-sidebar-body">
        <MarkdownPanel
          ref={panelRef}
          slug={story.id}
          content={story.content}
          tagConfigFor={tagConfigFor}
          onSave={handleSave}
          onSaved={() => { /* content already propagated inside handleSave */ }}
          onOpenArtifact={(slug) => { window.location.hash = `#/artifacts/${encodeURIComponent(slug)}`; }}
          isKnown={(slug) => bySlug.has(slug)}
          title="Description"
          placeholder="Double-click to add a description…"
        />
      </div>

      {confirmRemove && (
        <ConfirmDialog
          title="Remove story"
          confirmLabel="Remove"
          danger
          busy={removeBusy}
          onConfirm={() => void handleRemove()}
          onClose={() => setConfirmRemove(false)}
        >
          <p>
            Remove the story <strong>{story.name}</strong>? All {story.steps.length} step
            {story.steps.length === 1 ? "" : "s"} will be deleted. This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
    </aside>
  );
}
