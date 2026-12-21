/**
 * StoryView
 *
 * Top-level view for a single story. Fetches story detail, then renders
 * StoryGraph (center) and a context-sensitive right sidebar:
 *   - StorySidebar when the start node is selected
 *   - StepArtifactSidebar (the artifact referenced by the step) when a step is selected
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader } from "lucide-react";
import type { ArtifactDetail } from "./api";
import type { StoryDetail } from "../shared/types";
import { api, errorMessage } from "./api";
import { useData } from "./data";
import { navigate } from "./route";
import { StoryGraph, type StorySelection } from "./StoryGraph";
import { StorySidebar } from "./StorySidebar";
import { useSidebarResize } from "./useSidebarResize";
import { MarkdownPanel, type MarkdownPanelHandle } from "./MarkdownPanel";
import { TypeBadge, TypeChip } from "./icons";

// ── Sidebar shown when a step is selected ─────────────────────────────────────

interface StepArtifactSidebarProps {
  artifactSlug: string;
}

function StepArtifactSidebar({ artifactSlug }: StepArtifactSidebarProps) {
  const { version, bySlug, typeFor, tagConfigFor } = useData();
  const [detail, setDetail] = useState<ArtifactDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const panelRef = useRef<MarkdownPanelHandle>(null);
  const { width, resizing, onMouseDown } = useSidebarResize();

  useEffect(() => {
    let alive = true;
    setDetail(null);
    setLoadError(null);
    api.getArtifact(artifactSlug).then(
      (d) => { if (alive) { setDetail(d); setLoadError(null); } },
      (e) => { if (alive) setLoadError(errorMessage(e)); },
    );
    return () => { alive = false; };
  }, [artifactSlug, version]);

  const summary = bySlug.get(artifactSlug);
  const type = summary ? typeFor(summary.type) : undefined;
  const isKnown = useCallback((s: string) => bySlug.has(s), [bySlug]);

  return (
    <aside className="sidebar" aria-label={`Artifact ${summary?.name ?? artifactSlug}`} style={{ width }}>
      <div
        className={`sidebar-resize-handle${resizing ? " active" : ""}`}
        onMouseDown={onMouseDown}
        aria-hidden
      />
      <div className="sidebar-header">
        <TypeBadge color={type?.color ?? ""} icon={type?.icon ?? "File"} size={40} />
        <div className="title">
          <h2>{summary?.name ?? artifactSlug}</h2>
          <div className="sub">
            {summary && <TypeChip color={type?.color ?? ""} name={summary.type} />}{" "}
            v{summary?.version} · <span className="mono">{artifactSlug}</span>
          </div>
        </div>
      </div>
      <div className="sidebar-body">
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
            onSaved={() => {}}
          />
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

  // Track the story id whose data is currently loaded so we can reset selection on navigation.
  const loadedId = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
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

  // Selection callbacks must stay referentially stable: StoryGraph keeps its
  // row components memoized, and freshly-allocated arrows here would defeat
  // that memoization on every StoryView state update (e.g. after a step save).
  const handleSelectStart = useCallback(() => setSelection({ type: "start" }), []);
  const handleSelectStep = useCallback((index: number) => setSelection({ type: "step", index }), []);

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
      ? story.steps.find((s) => s.index === selection.index) ?? null
      : null;

  return (
    <div className="canvas story-canvas">
      <StoryGraph
        story={story}
        selection={selection}
        onSelectStart={handleSelectStart}
        onSelectStep={handleSelectStep}
        onStoryChange={handleStoryChange}
      />
      {selection.type === "start" && (
        <StorySidebar
          story={story}
          onDescriptionChange={handleDescriptionChange}
          onRemoved={handleRemoved}
        />
      )}
      {selection.type === "step" && selectedStep && (
        <StepArtifactSidebar
          key={selectedStep.artifactSlug}
          artifactSlug={selectedStep.artifactSlug}
        />
      )}
    </div>
  );
}
