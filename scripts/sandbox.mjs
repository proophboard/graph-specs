#!/usr/bin/env node
// Recreates .temp/sandbox from fixtures/<name> (default: basic) and serves it.
// Usage: npm run sandbox [-- <fixture>] [--port <n>]
import { cp, rm, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const repo = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const fixture = args[0] && !args[0].startsWith("-") ? args.shift() : "basic";
const sandbox = join(repo, ".temp", "sandbox");

await rm(sandbox, { recursive: true, force: true });
await mkdir(sandbox, { recursive: true });
await cp(join(repo, "fixtures", fixture), sandbox, { recursive: true });
console.log(`Sandbox ready: ${sandbox} (fixture: ${fixture})`);

const child = spawn(process.execPath, [join(repo, "dist", "cli", "index.js"), ...args], {
  cwd: sandbox,
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
