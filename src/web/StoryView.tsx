/**
 * StoryView
 *
 * Top-level view for a single story. Fetches story detail, then renders
 * StoryGraph (center) and a context-sensitive right sidebar:
 *   - StorySidebar when the start node is selected
 *   - StepArtifactSidebar (the artifact referenced by the step) when a step is selected
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader } from "lucide-react";
import type { ArtifactDetail } from "./api";
import type { StoryDetail } from "../shared/types";
import { api, errorMessage } from "./api";
import { useData } from "./data";
import { navigate } from "./route";
import { StoryGraph, type StorySelection } from "./StoryGraph";import { StorySidebar } from "./StorySidebar";
import { NewArtifactDialog } from "./NewArtifactDialog";
import { useSidebarResize } from "./useSidebarResize";
import { MarkdownPanel, type MarkdownPanelHandle } from "./MarkdownPanel";
import { TypeBadge, TypeChip } from "./icons";

// ── Sidebar shown when a step is selected ─────────────────────────────────────

interface StepArtifactSidebarProps {
  artifactSlug: string;
  panelRef: React.RefObject<MarkdownPanelHandle | null>;
  onFocusGraph?: () => void;
}

function StepArtifactSidebar({ artifactSlug, panelRef, onFocusGraph }: StepArtifactSidebarProps) {
  const { version, loaded, bySlug, typeFor, tagConfigFor, refresh } = useData();
  const [detail, setDetail] = useState<ArtifactDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { width, resizing, onMouseDown } = useSidebarResize();

  const summary = bySlug.get(artifactSlug);
  const missing = loaded && !summary;
  const type = summary ? typeFor(summary.type) : undefined;
  const isKnown = useCallback((s: string) => bySlug.has(s), [bySlug]);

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

  // Reload whenever the data changed (our own saves, other processes), keeping
  // the existing detail mounted so an open edit isn't reset by an autosave refresh.
  useEffect(() => {
    if (missing) {
      setDetail(null);
      setLoadError(null);
      return;
    }
    let alive = true;
    api.getArtifact(artifactSlug).then(
      (d) => { if (alive) { setDetail(d); setLoadError(null); } },
      (e) => { if (alive) setLoadError(errorMessage(e)); },
    );
    return () => { alive = false; };
  }, [artifactSlug, version, missing]);

  return (
    <aside className="sidebar" aria-label={`Artifact ${summary?.name ?? artifactSlug}`} style={{ width }}>
      <div
        className={`sidebar-resize-handle${resizing ? " active" : ""}`}
        onMouseDown={onMouseDown}
        aria-hidden
      />
      <div className="sidebar-header">
        {missing ? (
          <span className="story-missing-badge lg" aria-hidden>
            <AlertTriangle size={20} />
          </span>
        ) : (
          <TypeBadge color={type?.color ?? ""} icon={type?.icon ?? "File"} size={40} />
        )}
        <div className="title">
          <h2 className={missing ? "mono" : undefined}>{summary?.name ?? artifactSlug}</h2>
          <div className="sub">
            {missing ? (
              <span className="story-missing-chip">Missing artifact</span>
            ) : (
              <>
                {summary && <TypeChip color={type?.color ?? ""} name={summary.type} />}{" "}
                v{summary?.version} · <span className="mono">{artifactSlug}</span>
              </>
            )}
          </div>
        </div>
      </div>
      <div className="sidebar-body">
        {missing ? (
          <div className="notice">
            No artifact with slug <span className="mono">{artifactSlug}</span> exists anymore. It may have been deleted
            or moved. You can remove this step from the story graph.
          </div>
        ) : (
          <>
            {loadError && <p className="error-text">{loadError}</p>}
            {detail && (
              <MarkdownPanel
                ref={panelRef}
                key={artifactSlug}
                slug={artifactSlug}
                content={detail.content}
                tagConfigFor={tagConfigFor}
                isKnown={isKnown}
                onOpenArtifact={(s) => { window.location.hash = `#/artifacts/${encodeURIComponent(s)}`; }}
                onSaved={() => void refresh()}
              />
            )}
          </>
        )}
      </div>
    </aside>
  );
}

// ── Main view ─────────────────────────────────────────────────────────────────

interface Props {
  storyId: string;
}

export function StoryView({ storyId }: Props) {
  const { version } = useData();
  const [story, setStory] = useState<StoryDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState<StorySelection>({ type: "start" });
  const [creatingArtifact, setCreatingArtifact] = useState(false);

  // Alt+N opens the new artifact dialog, matching ArtifactsView.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "n" && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        setCreatingArtifact(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Track the story id whose data is currently loaded so we can reset selection on navigation.
  const loadedId = useRef<string | null>(null);
  const storyPanelRef = useRef<MarkdownPanelHandle>(null);
  const artifactPanelRef = useRef<MarkdownPanelHandle>(null);

  // The branch whose path the user is currently following in the story graph.
  // Steps of other branches stay reachable through the branch chips rendered
  // at fork steps; switching the followed branch updates this state.
  const [followedBranch, setFollowedBranch] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    // Only show the full-view loader when switching to a different story;
    // background refreshes on version bumps must keep the graph and sidebars
    // (including an open Monaco edit session) mounted.
    if (loadedId.current !== storyId) {
      setLoading(true);
      setStory(null);
    }
    setError(null);
    api
      .getStory(storyId)
      .then((detail) => {
        if (cancelled) return;
        setStory(detail);
        // Reset selection only when switching to a different story.
        if (loadedId.current !== storyId) {
          loadedId.current = storyId;
          // Default to start selected; if steps exist the user can click a step.
          setSelection({ type: "start" });
          setFollowedBranch("");
        }
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [storyId, version]);

  const handleStoryChange = useCallback((updated: StoryDetail) => {
    setStory(updated);
  }, []);

  const handleDescriptionChange = useCallback((content: string) => {
    setStory((prev) => prev ? { ...prev, content } : prev);
  }, []);

  const handleRemoved = useCallback(() => {
    navigate({ view: "stories", id: null });
  }, []);

  // Selection and shortcut callbacks must stay referentially stable: StoryGraph
  // keeps its row components memoized, and freshly-allocated arrows here would
  // defeat that memoization on every StoryView state update (e.g. after a step save).
  const handleSelectStart = useCallback(() => {
    setSelection({ type: "start" });
    setFollowedBranch("");
  }, []);
  const handleSelectStep = useCallback((branch: string, index: number) => {
    setSelection({ type: "step", branch, index });
    // Navigating into a step of a branch follows that branch onward.
    setFollowedBranch(branch);
  }, []);
  const handleSelectFinish = useCallback(() => {
    setSelection({ type: "finish" });
  }, []);
  const handleUnfinish = useCallback(() => {
    // After clearing the finish flag the focused step is still selected; go back to it.
    setSelection((prev) => (prev.type === "finish" ? { type: "start" } : prev));
  }, []);
  const handleEditStoryDescription = useCallback(() => {
    storyPanelRef.current?.startEditing();
  }, []);
  const handleEditStepArtifact = useCallback(() => {
    artifactPanelRef.current?.startEditing();
  }, []);
  const handleFocusGraph = useCallback(() => {
    document.querySelector<HTMLElement>(".story-graph")?.focus();
  }, []);

  if (loading) {
    return (
      <div className="canvas story-canvas story-loading">
        <Loader size={28} className="spin" aria-label="Loading story…" />
      </div>
    );
  }

  if (error || !story) {
    return (
      <div className="canvas story-canvas story-error">
        <p className="error-text">{error ?? "Story not found."}</p>
      </div>
    );
  }

  // Determine which step's artifact to show when a step is selected.
  const selectedStep =
    selection.type === "step"
      ? story.steps.find((s) => s.branch === selection.branch && s.index === selection.index) ?? null
      : null;

  return (
    <div className="canvas story-canvas">
      <StoryGraph
        story={story}
        selection={selection}
        followedBranch={followedBranch}
        onSelectStart={handleSelectStart}
        onSelectStep={handleSelectStep}
        onStoryChange={handleStoryChange}
        onEditStoryDescription={handleEditStoryDescription}
        onEditStepArtifact={handleEditStepArtifact}
        onSelectFinish={handleSelectFinish}
        onUnfinish={handleUnfinish}
      />
      {(selection.type === "start" || selection.type === "finish") && (
        <StorySidebar
          story={story}
          onDescriptionChange={handleDescriptionChange}
          onRemoved={handleRemoved}
          panelRef={storyPanelRef}
          onFocusGraph={handleFocusGraph}
        />
      )}
      {selection.type === "step" && selectedStep && (
        <StepArtifactSidebar
          key={selectedStep.artifactSlug}
          artifactSlug={selectedStep.artifactSlug}
          panelRef={artifactPanelRef}
          onFocusGraph={handleFocusGraph}
        />
      )}
      {creatingArtifact && (
        <NewArtifactDialog
          onCreated={() => {}}
          onClose={() => setCreatingArtifact(false)}
        />
      )}
    </div>
  );
}
