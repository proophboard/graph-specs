import { BookOpen, Shapes, Tags, Waypoints } from "lucide-react";
import { ArtifactsView } from "./ArtifactsView";
import { navigate, useRoute } from "./route";
import { Topbar } from "./Topbar";
import { TagsView } from "./TagsView";
import { TypesView } from "./TypesView";
import { StoriesView } from "./StoriesView";
import { StoryView } from "./StoryView";
import { StoriesSearchProvider } from "./storiesSearch";

export function App() {
  const route = useRoute();
  return (
    <StoriesSearchProvider>
      <div className="app">
      <Topbar />
      <div className="workspace">
        <nav className="leftbar" aria-label="Views">
          <a
            href="#/artifacts"
            title="Artifacts"
            aria-label="Artifacts"
            aria-current={route.view === "artifacts" ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate({ view: "artifacts", id: null });
            }}
          >
            <Waypoints size={20} aria-hidden />
          </a>
          <a
            href="#/types"
            title="Artifact types"
            aria-label="Artifact types"
            aria-current={route.view === "types" ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate({ view: "types", id: null });
            }}
          >
            <Shapes size={20} aria-hidden />
          </a>
          <a
            href="#/tags"
            title="Tags"
            aria-label="Tags"
            aria-current={route.view === "tags" ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate({ view: "tags", id: null });
            }}
          >
            <Tags size={20} aria-hidden />
          </a>
          <a
            href="#/stories"
            title="Stories"
            aria-label="Stories"
            aria-current={route.view === "stories" ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate({ view: "stories", id: null });
            }}
          >
            <BookOpen size={20} aria-hidden />
          </a>
        </nav>
        {route.view === "types" ? (
          <TypesView selected={route.id} />
        ) : route.view === "tags" ? (
          <TagsView selected={route.id} />
        ) : route.view === "stories" ? (
          route.id ? (
            <StoryView storyId={route.id} />
          ) : (
            <StoriesView selected={null} />
          )
        ) : (
          <ArtifactsView selected={route.id} />
        )}
      </div>
    </div>
    </StoriesSearchProvider>
  );
}
