import type {
  ArtifactMeta,
  ArtifactPage,
  ArtifactSummary,
  ArtifactType,
  ArtifactTypeList,
  ArtifactTypeTemplate,
  ArtifactTypeTemplateResult,
  DeleteArtifactResult,
  DeleteArtifactTypeResult,
  DeleteArtifactTypeTemplateResult,
  MoveArtifactResult,
  RenameArtifactTypeResult,
  StorySummary,
  StoryDetail,
  StoryStep,
  TagConfig,
  TagConfigList,
} from "../shared/types";

/** The web app only talks to the server API (ADR 0001). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (body as { error?: string }).error;
    throw new ApiError(res.status, message ?? `Request failed (${res.status})`);
  }
  return body as T;
}

const command = <T>(name: string, input: object) =>
  request<T>(`/api/commands/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });

export type ArtifactDetail = ArtifactSummary & { content: string };

export const api = {
  listTypes: () => request<ArtifactTypeList>("/api/types"),

  /** All artifacts (without content), following the cursor. */
  async listAllArtifacts(): Promise<ArtifactSummary[]> {
    const items: ArtifactSummary[] = [];
    let after: string | null = null;
    do {
      const query: string = new URLSearchParams({ limit: "500", ...(after ? { after } : {}) }).toString();
      const page: ArtifactPage = await request<ArtifactPage>(`/api/artifacts?${query}`);
      items.push(...page.items);
      after = page.nextCursor;
    } while (after);
    return items;
  },

  getArtifact: (slug: string) => request<ArtifactDetail>(`/api/artifacts/${encodeURIComponent(slug)}`),

  addArtifactType: (input: ArtifactType) => command<ArtifactType & { file: string }>("add-artifact-type", input),
  updateArtifactType: (input: { name: string; color?: string; icon?: string; category?: string }) =>
    command<ArtifactType & { file: string }>("update-artifact-type", input),
  renameArtifactType: (input: { name: string; newName: string; dryRun?: boolean }) =>
    command<RenameArtifactTypeResult>("rename-artifact-type", input),
  deleteArtifactType: (input: { name: string; dryRun?: boolean }) =>
    command<DeleteArtifactTypeResult>("delete-artifact-type", input),

  getArtifactTypeTemplate: (name: string) =>
    request<ArtifactTypeTemplate>(`/api/types/${encodeURIComponent(name)}/template`),
  setArtifactTypeTemplate: (input: { name: string; content: string }) =>
    command<ArtifactTypeTemplateResult>("add-artifact-type-template", input),
  deleteArtifactTypeTemplate: (input: { name: string }) =>
    command<DeleteArtifactTypeTemplateResult>("delete-artifact-type-template", input),

  addArtifact: (input: { name: string; type: string; content?: string }) =>
    command<ArtifactMeta & { file: string }>("add-artifact", input),
  changeArtifactMarkdown: (input: { slug: string; content: string }) =>
    command<ArtifactMeta & { file: string }>("change-artifact-markdown", input),
  renameArtifact: (input: { slug: string; name: string; dryRun?: boolean }) =>
    command<MoveArtifactResult>("rename-artifact", input),
  changeArtifactType: (input: { slug: string; type: string; dryRun?: boolean }) =>
    command<MoveArtifactResult>("change-artifact-type", input),
  deleteArtifact: (input: { slug: string; dryRun?: boolean }) =>
    command<DeleteArtifactResult>("delete-artifact", input),

  listTags: () => request<TagConfigList>("/api/tags"),
  addTag: (input: Omit<TagConfig, "name"> & { name: string }) =>
    command<TagConfig & { file: string }>("add-tag", input),
  updateTag: (input: { name: string } & Partial<Omit<TagConfig, "name">>) =>
    command<TagConfig & { file: string }>("update-tag", input),
  deleteTag: (input: { name: string; dryRun?: boolean }) =>
    command<{ name: string; file: string; deleted: boolean; dryRun: boolean }>("delete-tag", input),

  listStories: () => request<{ items: StorySummary[] }>("/api/stories"),
  getStory: (id: string) =>
    request<StoryDetail>(`/api/stories/${encodeURIComponent(id.split("/")[0]!)}/${encodeURIComponent(id.split("/")[1]!)}`),
  addStory: (input: { name: string; category: string; content?: string }) =>
    command<StorySummary>("add-story", input),
  changeStoryDescription: (input: { id: string; content: string }) =>
    command<StorySummary>("change-story-description", input),
  addStep: (input: { storyId: string; artifactSlug: string; content?: string; branch?: string }) =>
    command<StoryStep>("add-step", input),
  updateStep: (input: { storyId: string; step: number; content: string; branch?: string }) =>
    command<StoryStep>("update-step", input),
  removeStep: (input: { storyId: string; step: number; branch?: string }) =>
    command<{ storyId: string; branch: string; removedFrom: number; removedSteps: number[]; removedBranches: string[] }>("remove-step", input),
  removeStory: (input: { id: string }) =>
    command<{ id: string; deleted: boolean }>("remove-story", input),
  addBranch: (input: { storyId: string; name: string; artifactSlug: string; content?: string; fromBranch?: string; fromStep: number }) =>
    command<{ storyId: string; branch: { path: string; name: string }; step: StoryStep }>("add-branch", input),
  removeBranch: (input: { storyId: string; branch: string }) =>
    command<{ storyId: string; branch: string; removedBranches: string[] }>("remove-branch", input),
  joinBranch: (input: { storyId: string; branch: string; step: number; fromBranch: string; fromStep: number }) =>
    command<{ storyId: string; target: { branch: string; step: number }; source: { branch: string; step: number } }>("join-branch", input),
  removeJoin: (input: { storyId: string; branch: string; step: number; fromBranch: string; fromStep: number }) =>
    command<{ storyId: string; target: { branch: string; step: number }; source: { branch: string; step: number } }>("remove-join", input),
  setStoryFinish: (input: { storyId: string; step: number; branch?: string; isFinish?: boolean }) =>
    command<import("../shared/types.js").StoryStep>("set-story-finish", input),
};

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
