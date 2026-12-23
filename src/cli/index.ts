#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { startServer } from "../server/server.js";
import { CONFIG_FILE, loadConfig, resolveSpecsRoot } from "../core/config.js";
import { initSpecs } from "../core/init.js";
import { addArtifactType } from "../core/add-artifact-type.js";
import { updateArtifactType } from "../core/update-artifact-type.js";
import { addArtifact } from "../core/add-artifact.js";
import { ArtifactIndex } from "../core/artifact-index.js";
import { getArtifact } from "../core/get-artifact.js";
import { listArtifacts } from "../core/list-artifacts.js";
import { changeArtifactType } from "../core/change-artifact-type.js";
import { renameArtifact } from "../core/rename-artifact.js";
import type { MoveArtifactResult } from "../shared/types.js";
import { changeArtifactMarkdown } from "../core/change-artifact-markdown.js";
import { deleteArtifact } from "../core/delete-artifact.js";
import { deleteArtifactType } from "../core/delete-artifact-type.js";
import { renameArtifactType } from "../core/rename-artifact-type.js";
import { listArtifactTypes } from "../core/list-artifact-types.js";
import { addTag } from "../core/add-tag.js";
import { updateTag } from "../core/update-tag.js";
import { deleteTag } from "../core/delete-tag.js";
import { listTags } from "../core/list-tags.js";
import { addArtifactTypeTemplate } from "../core/add-artifact-type-template.js";
import { deleteArtifactTypeTemplate } from "../core/delete-artifact-type-template.js";
import { getArtifactTypeTemplate } from "../core/get-artifact-type-template.js";
import { listStories } from "../core/list-stories.js";
import { getStory } from "../core/get-story.js";
import { changeStoryDescription } from "../core/change-story-description.js";
import { addBranch } from "../core/add-branch.js";
import { removeBranch } from "../core/remove-branch.js";
import { joinBranch } from "../core/join-branch.js";
import { removeJoin } from "../core/remove-join.js";
import { setStoryFinish } from "../core/set-story-finish.js";
import { StoryIndex } from "../core/story-index.js";
import { addStory } from "../core/add-story.js";
import { addStep } from "../core/add-step.js";
import { updateStep } from "../core/update-step.js";
import { removeStep } from "../core/remove-step.js";
import { removeStory } from "../core/remove-story.js";
import { CommandError } from "../core/errors.js";

const HELP = `pb-gdd - organize markdown specs as a graph

IMPORTANT FOR AI AGENTS
  Do not write spec files directly. All writes must go through this CLI so that
  slugs stay consistent and cross-file links are updated automatically.
  Reading spec files directly from the filesystem is fine.

Usage:
  pb-gdd [--help|-h]
      Print this help text.

  pb-gdd [serve] [--port <n>] [--config <path>]
      Start the local web UI (default port 4321). Not useful for agents; use
      the read/query commands below instead.
      --config   path to pb.gdd.json (defaults to ./pb.gdd.json).
                 Useful when running from outside the specs directory, e.g.
                 from the repo root: pb-gdd serve --config system-specs/pb.gdd.json

  pb-gdd init [--no-preset]
      Create ${CONFIG_FILE} and the specs/ directory. Pass --no-preset to skip
      the built-in example types and tags.

READING

  pb-gdd list-artifact-types
      Print all artifact types as a JSON array. Run this first to discover
      valid type names before calling add-artifact or change-artifact-type.

  pb-gdd list-tags
      Print all configured tags as a JSON array. Tags without a config are valid
      (plain #Hashtag in markdown) but won't appear here.

  pb-gdd list-artifacts [--type <name>] [--q <text>] [--limit <n>]
                              [--after <slug>] [--include-content] [--all]
      Print artifacts as JSON lines (one per line). Each object includes the
      slug, name, type, tags, and incoming/outgoing relationship lists.
      --type     filter by artifact type name
      --q        full-text search across name and content
      --limit    page size (default: 20)
      --after    cursor from the previous page (printed to stderr as "next: --after <slug>")
      --include-content  include the full markdown body in each record
      --all      stream all pages without stopping

  pb-gdd get-artifact <slug>
      Print one artifact as JSON with its full markdown content and all
      incoming/outgoing relationships. Use this to read an artifact before
      editing it.

STORIES

  Stories are organized as a main path plus named branches. The main path lives
  in stories/<category>/<story>/steps/001.md…; each branch lives in
  stories/<category>/<story>/branches/<branch>/ with the same structure
  (index.md + steps/, plus a branches/ subfolder for sub-branches). Branch
  names are unique across the whole story; step numbering restarts at 001
  within each branch. Use --branch "" for the main path and --branch
  <branch-path> for a branch ("a/b" addresses sub-branch b of branch a).

  pb-gdd list-stories
      Print all stories as a JSON array.

  pb-gdd get-story <story-id>
      Print one story as JSON with description, branches and all steps
      (branch path, artifact slug, content, fork/join references).

  pb-gdd add-story --name <name> --category <category> [--content <markdown>]
      Create a story. The id is <category-kebab>/<name-kebab>.

  pb-gdd change-story-description <story-id> --content <markdown>
      Replace the story description body of index.md.

  pb-gdd remove-story <story-id>
      Delete the whole story folder including all branches.

  pb-gdd add-step <story-id> --artifact <slug> [--branch <branch-path>] [--content <markdown>]
      Append a step to the main path or the given branch.

  pb-gdd update-step <story-id> --step <n> [--branch <branch-path>] --content <markdown>
      Replace the markdown body of a step, preserving its frontmatter refs.

  pb-gdd remove-step <story-id> --step <n> [--branch <branch-path>]
      Remove the step and all following steps of that branch. Branches forking
      off any removed step are removed as well; dangling join references are
      cleaned from the remaining step files.

  pb-gdd add-branch <story-id> --name <branch-name> --artifact <slug> --from-step <n> [--from-branch <branch-path>] [--content <markdown>]
      Create a branch forking at the given step of the parent path. The branch's
      first step references the given artifact. The fork step records the branch
      in its frontmatter; the branch's first step records the fork.

  pb-gdd remove-branch <story-id> --branch <branch-path>
      Delete the branch folder including its steps and sub-branches, then clean
      dangling fork/join references from the remaining step files.

  pb-gdd join-branch <story-id> --branch <branch-path> --step <n> --from-branch <branch-path> --from-step <n>
      Join a source step (of --from-branch) into the target step (--step of
      --branch). Both involved step files record the join in their frontmatter.

  pb-gdd remove-join <story-id> --branch <branch-path> --step <n> --from-branch <branch-path> --from-step <n>
      Remove a previously recorded join between the two steps.

WRITING

  pb-gdd add-artifact-type --name <name> --color <palette-color> --icon <LucideIconName> [--category <category>]
      Create a new artifact type. color must be a palette token: a hue name
      combined with a shade, e.g. "blue-500". Valid hues: red, orange, amber,
      green, teal, cyan, blue, violet, pink, gray. Valid shades: 100–900 in
      steps of 100 (100 = lightest, 900 = darkest). icon must be a valid Lucide
      icon name (PascalCase, e.g. "ShoppingCart"). --category is an optional
      free-form label used to group types in the UI (e.g. "Architecture").

  pb-gdd update-artifact-type --name <name> [--color <palette-color>] [--icon <LucideIconName>]
      Change the color and/or icon of an existing type. --name is the current
      type name. color and icon follow the same rules as add-artifact-type.
      At least one of --color or --icon is required.

  pb-gdd add-artifact --name <name> --type <type-name> [--content <markdown>]
      Create a new artifact. --type must match an existing type name from
      list-artifact-types. --content is the initial markdown body; omit to
      start blank. The new slug is printed on success.

  graph-specs change-artifact-markdown <slug> --content <markdown>
      Replace the full markdown body of an artifact. The YAML frontmatter
      (name, type, slug) is preserved. Use this to update content or add/
      remove links between artifacts.

      To link to another artifact, include a standard markdown link in the body:
        [label](/artifacts/<slug>)        — outgoing relationship
        [label](/artifacts/<slug> "edge label")   — with an edge label
        [label](/artifacts/<slug> "<- edge label") — reverse direction (incoming)

  graph-specs rename-artifact <slug> --name <new-name> [--dry-run]
      Rename an artifact. The slug changes and all links to it across every
      file are updated automatically. Use --dry-run to preview changes.

  graph-specs change-artifact-type <slug> --type <type-name> [--dry-run]
      Move an artifact to a different type. The slug changes and all links are
      updated. Use --dry-run to preview.

  graph-specs delete-artifact <slug> [--dry-run]
      Delete all versions of an artifact. Fails if the artifact has any
      relationships. Use --dry-run to see what would be removed.

  graph-specs rename-artifact-type <name> --new-name <new-name> [--dry-run]
      Rename a type. All artifact slugs under that type change and every link
      is updated. Use --dry-run to preview.

  graph-specs delete-artifact-type <name> [--dry-run]
      Delete a type. Fails if any artifact uses it. Use --dry-run to check.

  graph-specs add-tag --name <TagName> [--color <palette-color>] [--icon <LucideIconName>]
                      [--effects <effect> ...]
      Create a config for a tag. --name must match the hashtag word used in
      markdown (letters, digits, underscores; starts with a letter or underscore).
      --color and --icon are optional and follow the same rules as artifact types.
      --effects is a list of visual effects to apply to nodes that carry the tag.
      Valid effects: override-color, pulse, dashed-edges, animated-edges, dim, outline-only.
      Example: --effects pulse --effects override-color

  graph-specs update-tag --name <TagName> [--color <palette-color>] [--icon <LucideIconName>]
                         [--effects <effect> ...]
      Update the config of an existing tag. Pass --color "" or --icon "" to
      clear those fields. Pass --effects with no value to clear all effects.

  graph-specs delete-tag <TagName> [--dry-run]
      Delete a tag config. The #Hashtag can still be used in markdown; only
      the visual config is removed. Use --dry-run to preview.

ARTIFACT TYPE TEMPLATES

  graph-specs add-artifact-type-template <type-name> --content <markdown>
      Set (or replace) the markdown template for an artifact type.
      The template is stored as types/<kebab-name>.template.md.
      Templates may contain %% placeholder %% markers that the user/agent
      must fill in. New artifacts of this type will be pre-filled with the
      template, and later edits are validated against it.

  graph-specs get-artifact-type-template <type-name>
      Print the template for an artifact type as JSON.

  graph-specs delete-artifact-type-template <type-name>
      Remove the template for an artifact type.

  graph-specs help
      Same as --help.
`;

async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question} [Y/n] `)).trim().toLowerCase();
    return answer === "" || answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

async function init(cwd: string, preset = true): Promise<void> {
  const { specsRoot, agentsWarning } = await initSpecs(cwd, { preset });
  const presetNote = preset ? " (with preset types and tags)" : "";
  console.log(`Created ${CONFIG_FILE} and ${specsRoot} (artifacts/, stories/, types/, tags/)${presetNote}`);
  if (agentsWarning) console.warn(agentsWarning);
}

async function serve(cwd: string, port: number): Promise<number> {
  let config = await loadConfig(cwd);
  if (!config) {
    console.log(`No ${CONFIG_FILE} found in ${cwd}.`);
    if (!(await confirm("Initialize specs here?"))) {
      console.log(`Run \`graph-specs init\` to set up a specs directory.`);
      return 1;
    }
    await init(cwd);
    config = await loadConfig(cwd);
    if (!config) return 1;
  }
  const root = resolveSpecsRoot(cwd, config);
  const running = await startServer({ root, port });
  console.log(`Serving ${root} at http://localhost:${running.port}`);
  return -1; // keep running
}

async function indexOf(cwd: string): Promise<ArtifactIndex> {
  const config = await loadConfig(cwd);
  if (!config) throw new Error(`No ${CONFIG_FILE} found in ${cwd}. Run \`graph-specs init\` first.`);
  // Short-lived process: validate the files once, so all pages of --all come from one snapshot.
  return new ArtifactIndex(resolveSpecsRoot(cwd, config), 60_000);
}

/** Resolves the specs root from the config, throwing a helpful error when absent. */
async function resolveSpecs(cwd: string): Promise<{ specsRoot: string }> {
  const config = await loadConfig(cwd);
  if (!config) throw new Error(`No ${CONFIG_FILE} found in ${cwd}. Run \`graph-specs init\` first.`);
  return { specsRoot: resolveSpecsRoot(cwd, config) };
}

/** Short-lived story index for read commands. */
async function storyIndexOf(cwd: string): Promise<StoryIndex> {
  const { specsRoot } = await resolveSpecs(cwd);
  return new StoryIndex(specsRoot, 60_000);
}

function printMove(r: MoveArtifactResult): void {
  console.log(`${r.dryRun ? "Would move" : "Moved"} artifact ${r.oldSlug} -> ${r.newSlug}`);
  for (const f of r.renamedFiles) console.log(`  rename ${f.from} -> ${f.to}`);
  for (const f of r.updatedFiles) console.log(`  update ${f}`);
}

async function main(argv: string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      port: { type: "string", short: "p", default: "4321" },
      name: { type: "string" },
      color: { type: "string" },
      icon: { type: "string" },
      category: { type: "string" },
      type: { type: "string" },
      content: { type: "string" },
      q: { type: "string" },
      limit: { type: "string" },
      after: { type: "string" },
      "include-content": { type: "boolean" },
      all: { type: "boolean" },
      "dry-run": { type: "boolean" },
      "new-name": { type: "string" },
      "no-preset": { type: "boolean" },
      effects: { type: "string", multiple: true },
      config: { type: "string", short: "c" },
      // Story commands
      description: { type: "string" },
      step: { type: "string" },
      branch: { type: "string" },
      "from-branch": { type: "string" },
      "from-step": { type: "string" },
      artifact: { type: "string" },
      slug: { type: "string" },
      "is-finish": {type: "boolean"}
    },
  });
  const [command = "serve", ...args] = positionals;
  const cwd = values.config ? resolve(values.config, "..") : resolve(".");

  if (values.help) {
    console.log(HELP);
    return 0;
  }

  switch (command) {
    case "serve":
      return serve(cwd, Number(values.port));
    case "init":
      await init(cwd, !values["no-preset"]);
      return 0;
    case "add-artifact-type": {
      const config = await loadConfig(cwd);
      if (!config) throw new Error(`No ${CONFIG_FILE} found in ${cwd}. Run \`graph-specs init\` first.`);
      const { name, color, icon, category } = values;
      const type = await addArtifactType(resolveSpecsRoot(cwd, config), { name, color, icon, category });
      console.log(`Added artifact type "${type.name}" (types/${type.file})`);
      return 0;
    }
    case "update-artifact-type": {
      const config = await loadConfig(cwd);
      if (!config) throw new Error(`No ${CONFIG_FILE} found in ${cwd}. Run \`graph-specs init\` first.`);
      const { name, color, icon } = values;
      const type = await updateArtifactType(resolveSpecsRoot(cwd, config), { name, color, icon });
      console.log(`Updated artifact type "${type.name}" (types/${type.file})`);
      return 0;
    }
    case "add-artifact": {
      const config = await loadConfig(cwd);
      if (!config) throw new Error(`No ${CONFIG_FILE} found in ${cwd}. Run \`graph-specs init\` first.`);
      const { name, type, content } = values;
      const artifact = await addArtifact(resolveSpecsRoot(cwd, config), { name, type, content, currentVersion: config.currentVersion });
      console.log(`Added artifact "${artifact.name}" (${artifact.file})`);
      return 0;
    }
    case "rename-artifact": {
      const index = await indexOf(cwd);
      printMove(await renameArtifact(index.specsRoot, { slug: args[0], name: values.name, dryRun: values["dry-run"] }));
      return 0;
    }
    case "change-artifact-type": {
      const index = await indexOf(cwd);
      printMove(await changeArtifactType(index.specsRoot, { slug: args[0], type: values.type, dryRun: values["dry-run"] }));
      return 0;
    }
    case "change-artifact-markdown": {
      const config = await loadConfig(cwd);
      if (!config) throw new Error(`No ${CONFIG_FILE} found in ${cwd}. Run \`graph-specs init\` first.`);
      const index = await indexOf(cwd);
      const artifact = await changeArtifactMarkdown(index.specsRoot, {
        slug: args[0],
        content: values.content,
        currentVersion: config.currentVersion,
      });
      console.log(`Changed markdown of "${artifact.name}" (${artifact.file})`);
      return 0;
    }
    case "delete-artifact": {
      const index = await indexOf(cwd);
      const r = await deleteArtifact(index.specsRoot, { slug: args[0], dryRun: values["dry-run"] });
      console.log(
        r.deleted
          ? `Deleted artifact ${r.slug}`
          : `Artifact ${r.slug} ${r.deletable ? "can be deleted" : "cannot be deleted"} (dry run)`,
      );
      for (const f of r.files) console.log(`  ${r.deleted ? "deleted" : "file"} ${f}`);
      for (const rel of r.relationships) console.log(`  relationship ${rel.direction} "${rel.label}" ${rel.slug}`);
      for (const f of r.looseReferences) console.log(`  warning: ${f} links to it and will be left dangling`);
      return 0;
    }
    case "rename-artifact-type": {
      const index = await indexOf(cwd);
      const r = await renameArtifactType(index.specsRoot, {
        name: args[0],
        newName: values["new-name"],
        dryRun: values["dry-run"],
      });
      console.log(`${r.dryRun ? "Would rename" : "Renamed"} artifact type ${r.oldType} -> ${r.newType} ("${r.name}")`);
      for (const a of r.movedArtifacts) console.log(`  artifact ${a.oldSlug} -> ${a.newSlug}`);
      for (const f of r.updatedFiles) console.log(`  update ${f}`);
      return 0;
    }
    case "delete-artifact-type": {
      const index = await indexOf(cwd);
      const r = await deleteArtifactType(index.specsRoot, { name: args[0], dryRun: values["dry-run"] });
      console.log(
        r.deleted
          ? `Deleted artifact type "${r.name}"`
          : `Artifact type "${r.name}" ${r.deletable ? "can be deleted" : "cannot be deleted"} (dry run)`,
      );
      for (const slug of r.artifacts) console.log(`  used by ${slug}`);
      return 0;
    }
    case "list-artifact-types": {
      const index = await indexOf(cwd);
      console.log(JSON.stringify(await listArtifactTypes(index.specsRoot), null, 2));
      return 0;
    }
    case "list-artifacts": {
      const index = await indexOf(cwd);
      let after: string | undefined = values.after;
      for (;;) {
        const page = await listArtifacts(index, {
          type: values.type,
          q: values.q,
          limit: values.limit,
          after,
          includeContent: values["include-content"],
        });
        for (const item of page.items) console.log(JSON.stringify(item));
        if (!values.all || !page.nextCursor) {
          if (page.nextCursor) console.error(`next: --after ${page.nextCursor}`);
          return 0;
        }
        after = page.nextCursor;
      }
    }
    case "get-artifact": {
      const artifact = await getArtifact(await indexOf(cwd), { slug: args[0] });
      console.log(JSON.stringify(artifact, null, 2));
      return 0;
    }
    case "list-tags": {
      const index = await indexOf(cwd);
      console.log(JSON.stringify(await listTags(index.specsRoot), null, 2));
      return 0;
    }
    case "add-tag": {
      const index = await indexOf(cwd);
      const tag = await addTag(index.specsRoot, {
        name: values.name,
        color: values.color,
        icon: values.icon,
        effects: values.effects,
      });
      console.log(`Added tag config "${tag.name}" (tags/${tag.file})`);
      return 0;
    }
    case "update-tag": {
      const index = await indexOf(cwd);
      const tag = await updateTag(index.specsRoot, {
        name: values.name,
        color: values.color,
        icon: values.icon,
        effects: values.effects,
      });
      console.log(`Updated tag config "${tag.name}" (tags/${tag.file})`);
      return 0;
    }
    case "delete-tag": {
      const index = await indexOf(cwd);
      const r = await deleteTag(index.specsRoot, { name: args[0], dryRun: values["dry-run"] });
      console.log(r.deleted ? `Deleted tag config "${r.name}"` : `Tag config "${r.name}" can be deleted (dry run)`);
      return 0;
    }
    case "list-stories": {
      const index = await storyIndexOf(cwd);
      const list = await listStories(index);
      console.log(JSON.stringify(list.items, null, 2));
      return 0;
    }
    case "get-story": {
      const index = await storyIndexOf(cwd);
      const detail = await getStory(index, { id: args[0] });
      console.log(JSON.stringify(detail, null, 2));
      return 0;
    }
    case "add-story": {
      const { specsRoot } = await resolveSpecs(cwd);
      const story = await addStory(specsRoot, {
        name: values.name,
        category: values.category,
        content: values.content,
      });
      console.log(`Added story "${story.name}" (${story.id})`);
      return 0;
    }
    case "change-story-description": {
      const { specsRoot } = await resolveSpecs(cwd);
      const story = await changeStoryDescription(specsRoot, { id: args[0], content: values.content });
      console.log(`Changed description of story "${story.name}" (${story.id})`);
      return 0;
    }
    case "remove-story": {
      const { specsRoot } = await resolveSpecs(cwd);
      const r = await removeStory(specsRoot, { id: args[0] });
      console.log(`Removed story "${r.id}"`);
      return 0;
    }
    case "add-step": {
      const { specsRoot } = await resolveSpecs(cwd);
      const step = await addStep(specsRoot, {
        storyId: args[0],
        artifactSlug: values.artifact ?? values.slug,
        content: values.content,
        branch: values.branch ?? "",
      });
      console.log(`Added step ${step.index} (${step.artifactSlug}) to branch "${step.branch || "main"}"`);
      return 0;
    }
    case "update-step": {
      const { specsRoot } = await resolveSpecs(cwd);
      const step = await updateStep(specsRoot, {
        storyId: args[0],
        step: values.step,
        content: values.content,
        branch: values.branch ?? "",
      });
      console.log(`Updated step ${step.index} of branch "${step.branch || "main"}"`);
      return 0;
    }
    case "remove-step": {
      const { specsRoot } = await resolveSpecs(cwd);
      const r = await removeStep(specsRoot, {
        storyId: args[0],
        step: values.step,
        branch: values.branch ?? "",
      });
      console.log(`Removed steps ${r.removedSteps.join(", ")} from branch "${r.branch || "main"}"`);
      for (const b of r.removedBranches) console.log(`  removed branch ${b}`);
      return 0;
    }
    case "add-branch": {
      const { specsRoot } = await resolveSpecs(cwd);
      const r = await addBranch(specsRoot, {
        storyId: args[0],
        name: values.name,
        artifactSlug: values.artifact ?? values.slug,
        content: values.content,
        fromBranch: values["from-branch"] ?? "",
        fromStep: values["from-step"],
      });
      console.log(`Added branch "${r.branch.name}" (${r.branch.path}) starting at ${r.step.artifactSlug}`);
      return 0;
    }
    case "remove-branch": {
      const { specsRoot } = await resolveSpecs(cwd);
      const r = await removeBranch(specsRoot, { storyId: args[0], branch: values.branch });
      console.log(`Removed branch "${r.branch}"`);
      for (const b of r.removedBranches) console.log(`  removed branch ${b}`);
      return 0;
    }
    case "join-branch": {
      const { specsRoot } = await resolveSpecs(cwd);
      const r = await joinBranch(specsRoot, {
        storyId: args[0],
        branch: values.branch ?? "",
        step: values.step,
        fromBranch: values["from-branch"] ?? "",
        fromStep: values["from-step"],
      });
      console.log(`Joined branch step ${r.source.step} ("${r.source.branch || "main"}") into step ${r.target.step} ("${r.target.branch || "main"}")`);
      return 0;
    }
    case "remove-join": {
      const { specsRoot } = await resolveSpecs(cwd);
      const r = await removeJoin(specsRoot, {
        storyId: args[0],
        branch: values.branch ?? "",
        step: values.step,
        fromBranch: values["from-branch"] ?? "",
        fromStep: values["from-step"],
      });
      console.log(`Removed join from branch step ${r.source.step} ("${r.source.branch || "main"}") into step ${r.target.step} ("${r.target.branch || "main"}")`);
      return 0;
    }
    case "set-story-finish": {
      const { specsRoot } = await resolveSpecs(cwd);
      const isFinish = values["is-finish"] !== undefined ? values["is-finish"] !== false : true;
      const r = await setStoryFinish(specsRoot, {
        storyId: args[0],
        branch: values.branch ?? "",
        step: values.step,
        isFinish,
      });
      const state = r.isFinish ? "marked as finish" : "finish flag cleared";
      console.log(`Step ${r.index} of branch "${r.branch || "main"}" ${state}`);
      return 0;
    }
    case "add-artifact-type-template": {
      const { specsRoot } = await resolveSpecs(cwd);
      const r = await addArtifactTypeTemplate(specsRoot, { name: args[0], content: values.content });
      console.log(`Set template for artifact type "${r.type}" (${r.file})`);
      return 0;
    }
    case "get-artifact-type-template": {
      const { specsRoot } = await resolveSpecs(cwd);
      const r = await getArtifactTypeTemplate(specsRoot, { name: args[0] });
      console.log(JSON.stringify(r, null, 2));
      return 0;
    }
    case "delete-artifact-type-template": {
      const { specsRoot } = await resolveSpecs(cwd);
      const r = await deleteArtifactTypeTemplate(specsRoot, { name: args[0] });
      console.log(`Deleted template for artifact type "${r.type}" (${r.file})`);
      return 0;
    }
    case "help":
    case "--help":
      console.log(HELP);
      return 0;
    default:
      console.error(`Unknown command: ${command}\n\n${HELP}`);
      return 1;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code >= 0) process.exitCode = code;
  },
  (err: unknown) => {
    console.error(err instanceof CommandError ? `Error: ${err.message}` : err instanceof Error ? err.message : err);
    process.exitCode = 1;
  },
);
