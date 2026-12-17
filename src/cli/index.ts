#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { startServer } from "../server/server.js";
import { CONFIG_FILE, loadConfig, resolveSpecsRoot } from "../core/config.js";
import { initSpecs } from "../core/init.js";
import { addArtifactType } from "../core/add-artifact-type.js";
import { updateArtifactType } from "../core/update-artifact-type.js";
import { CommandError } from "../core/errors.js";

const HELP = `graph-specs - organize markdown specs as a graph

Usage:
  graph-specs [serve] [--port <n>]   Serve the specs configured in ${CONFIG_FILE} (default command)
  graph-specs init                   Create ${CONFIG_FILE} and the specs directory
  graph-specs add-artifact-type --name <name> --color <#hex> --icon <LucideIconName>
                                     Add an artifact type (writes specs/types/<kebab-name>.json)
  graph-specs update-artifact-type --name <name> [--color <#hex>] [--icon <LucideIconName>]
                                     Update color and/or icon of an existing artifact type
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

async function init(cwd: string): Promise<void> {
  const root = await initSpecs(cwd);
  console.log(`Created ${CONFIG_FILE} and ${root} (artifacts/, stories/, types/)`);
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

async function main(argv: string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      port: { type: "string", short: "p", default: "4321" },
      name: { type: "string" },
      color: { type: "string" },
      icon: { type: "string" },
    },
  });
  const [command = "serve"] = positionals;
  const cwd = resolve(".");

  switch (command) {
    case "serve":
      return serve(cwd, Number(values.port));
    case "init":
      await init(cwd);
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
