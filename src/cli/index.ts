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
import { CommandError } from "../core/errors.js";

const HELP = `graph-specs - organize markdown specs as a graph

Usage:
  graph-specs [serve] [--port <n>]   Serve the specs configured in ${CONFIG_FILE} (default command)
  graph-specs init [--no-preset]     Create ${CONFIG_FILE} and the specs directory (--no-preset skips copying preset types/tags)
  graph-specs add-artifact-type --name <name> --color <palette-color> --icon <LucideIconName>
                                     Add an artifact type (writes specs/types/<kebab-name>.json)
  graph-specs update-artifact-type --name <name> [--color <palette-color>] [--icon <LucideIconName>]
                                     Update color and/or icon of an existing artifact type
  graph-specs add-artifact --name <name> --type <type-name> [--content <markdown>]
                                     Add an artifact (writes specs/artifacts/<type>-<name>.v1.md)
  graph-specs rename-artifact <slug> --name <new-name> [--dry-run]
                                     Rename an artifact (new slug) and update all links to it
  graph-specs change-artifact-type <slug> --type <type-name> [--dry-run]
                                     Change the type of an artifact (new slug) and update all links to it
  graph-specs change-artifact-markdown <slug> --content <markdown>
                                     Replace the markdown body of an artifact (frontmatter is kept)
  graph-specs delete-artifact <slug> [--dry-run]
                                     Delete all versions of an artifact, only if it has no relationships
  graph-specs rename-artifact-type <name> --new-name <new-name> [--dry-run]
                                     Rename an artifact type; slugs of its artifacts change and links are updated
  graph-specs delete-artifact-type <name> [--dry-run]
                                     Delete an artifact type, only if no artifact uses it
  graph-specs list-artifact-types    List all artifact types as JSON
  graph-specs list-artifacts [--type <t>] [--q <text>] [--limit <n>] [--after <slug>] [--include-content] [--all]
                                     Print artifacts with relationships as JSON lines (one page, or all with --all);
                                     the next cursor is printed to stderr
  graph-specs get-artifact <slug>    Print one artifact with content and relationships as JSON
  graph-specs help                   Show this help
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
  const root = await initSpecs(cwd, { preset });
  const presetNote = preset ? " (with preset types and tags)" : "";
  console.log(`Created ${CONFIG_FILE} and ${root} (artifacts/, stories/, types/, tags/)${presetNote}`);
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
      port: { type: "string", short: "p", default: "4321" },
      name: { type: "string" },
      color: { type: "string" },
      icon: { type: "string" },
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
    },
  });
  const [command = "serve", ...args] = positionals;
  const cwd = resolve(".");

  switch (command) {
    case "serve":
      return serve(cwd, Number(values.port));
    case "init":
      await init(cwd, !values["no-preset"]);
      return 0;
    case "add-artifact-type": {
      const config = await loadConfig(cwd);
      if (!config) throw new Error(`No ${CONFIG_FILE} found in ${cwd}. Run \`graph-specs init\` first.`);
      const { name, color, icon } = values;
      const type = await addArtifactType(resolveSpecsRoot(cwd, config), { name, color, icon });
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
      const artifact = await addArtifact(resolveSpecsRoot(cwd, config), { name, type, content });
      console.log(`Added artifact "${artifact.name}" (artifacts/${artifact.file})`);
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
      const index = await indexOf(cwd);
      const artifact = await changeArtifactMarkdown(index.specsRoot, { slug: args[0], content: values.content });
      console.log(`Changed markdown of "${artifact.name}" (artifacts/${artifact.file})`);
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
    case "help":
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
