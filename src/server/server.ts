import { createServer, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { listSpecs, readSpec, watchSpecs } from "../core/specs.js";
import { addArtifactType } from "../core/add-artifact-type.js";
import { updateArtifactType } from "../core/update-artifact-type.js";
import { addArtifact } from "../core/add-artifact.js";
import { ArtifactIndex } from "../core/artifact-index.js";
import { getArtifact } from "../core/get-artifact.js";
import { listArtifacts } from "../core/list-artifacts.js";
import { changeArtifactType } from "../core/change-artifact-type.js";
import { renameArtifact } from "../core/rename-artifact.js";
import { changeArtifactMarkdown } from "../core/change-artifact-markdown.js";
import { deleteArtifact } from "../core/delete-artifact.js";
import { deleteArtifactType } from "../core/delete-artifact-type.js";
import { renameArtifactType } from "../core/rename-artifact-type.js";
import { listArtifactTypes } from "../core/list-artifact-types.js";
import { listTags } from "../core/list-tags.js";
import { addTag } from "../core/add-tag.js";
import { updateTag } from "../core/update-tag.js";
import { deleteTag } from "../core/delete-tag.js";
import { addArtifactTypeTemplate } from "../core/add-artifact-type-template.js";
import { deleteArtifactTypeTemplate } from "../core/delete-artifact-type-template.js";
import { getArtifactTypeTemplate } from "../core/get-artifact-type-template.js";
import { StoryIndex } from "../core/story-index.js";
import { addStory } from "../core/add-story.js";
import { changeStoryDescription } from "../core/change-story-description.js";
import { addStep } from "../core/add-step.js";
import { updateStep } from "../core/update-step.js";
import { removeStep } from "../core/remove-step.js";
import { addBranch } from "../core/add-branch.js";
import { removeBranch } from "../core/remove-branch.js";
import { joinBranch } from "../core/join-branch.js";
import { removeJoin } from "../core/remove-join.js";
import { setStoryFinish } from "../core/set-story-finish.js";
import { removeStory } from "../core/remove-story.js";
import { listStories } from "../core/list-stories.js";
import { getStory } from "../core/get-story.js";
import { CommandError } from "../core/errors.js";
import { WebSocketHub } from "./websocket.js";
import type { ServerEvent } from "../shared/types.js";

export interface ServerOptions {
  /** Directory containing the markdown specs. */
  root: string;
  port: number;
  /** Directory with the built web app. Defaults to `dist/web` next to the compiled server. */
  webDir?: string;
}

export interface RunningServer {
  server: Server;
  port: number;
  close(): Promise<void>;
}

type Runner = (root: string, input: object) => Promise<unknown>;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

/** Core commands exposed over HTTP as POST /api/commands/<name>. */
const COMMANDS: Record<string, { status: number; run: Runner }> = {
  "add-artifact": { status: 201, run: addArtifact },
  "change-artifact-markdown": { status: 200, run: changeArtifactMarkdown },
  "rename-artifact-type": { status: 200, run: renameArtifactType },
  "delete-artifact-type": { status: 200, run: deleteArtifactType },
  "delete-artifact": { status: 200, run: deleteArtifact },
  "rename-artifact": { status: 200, run: renameArtifact },
  "change-artifact-type": { status: 200, run: changeArtifactType },
  "add-artifact-type": { status: 201, run: addArtifactType },
  "update-artifact-type": { status: 200, run: updateArtifactType },
  "add-tag": { status: 201, run: addTag },
  "update-tag": { status: 200, run: updateTag as Runner },
  "delete-tag": { status: 200, run: deleteTag },
  "add-artifact-type-template": { status: 200, run: addArtifactTypeTemplate },
  "delete-artifact-type-template": { status: 200, run: deleteArtifactTypeTemplate },
  "add-story": { status: 201, run: addStory },
  "change-story-description": { status: 200, run: changeStoryDescription },
  "add-step": { status: 201, run: addStep },
  "update-step": { status: 200, run: updateStep },
  "remove-step": { status: 200, run: removeStep },
  "add-branch": { status: 201, run: addBranch },
  "remove-branch": { status: 200, run: removeBranch },
  "join-branch": { status: 200, run: joinBranch },
  "remove-join": { status: 200, run: removeJoin },
  "set-story-finish": { status: 200, run: setStoryFinish },
  "remove-story": { status: 200, run: removeStory },
};

const ERROR_STATUS: Record<CommandError["code"], number> = {
  validation: 400,
  conflict: 409,
  "not-found": 404,
};

const MAX_BODY_BYTES = 64 * 1024;

async function readBody(req: AsyncIterable<Buffer | string>): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.from(chunk);
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new Error("body too large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const root = resolve(options.root);
  const webDir = resolve(
    options.webDir ?? join(dirname(fileURLToPath(import.meta.url)), "..", "web"),
  );
  const hub = new WebSocketHub();
  // One long-lived index: queries only re-read files whose mtime/size changed.
  const index = new ArtifactIndex(root);
  const storyIndex = new StoryIndex(root);

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const pathname = decodeURIComponent(url.pathname);

      if (pathname === "/api/specs") {
        return sendJson(res, 200, await listSpecs(root));
      }
      if (pathname.startsWith("/api/specs/")) {
        const doc = await readSpec(root, pathname.slice("/api/specs/".length));
        return doc ? sendJson(res, 200, doc) : sendJson(res, 404, { error: "not found" });
      }
      if (pathname === "/api/types") {
        if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
        return sendJson(res, 200, await listArtifactTypes(root));
      }
      // GET /api/types/:name/template
      const typeTemplateMatch = pathname.match(/^\/api\/types\/([^/]+)\/template$/);
      if (typeTemplateMatch) {
        if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
        try {
          const name = decodeURIComponent(typeTemplateMatch[1]!);
          return sendJson(res, 200, await getArtifactTypeTemplate(root, { name }));
        } catch (err) {
          if (err instanceof CommandError) return sendJson(res, ERROR_STATUS[err.code], { error: err.message });
          throw err;
        }
      }
      if (pathname === "/api/tags") {
        if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
        return sendJson(res, 200, await listTags(root));
      }
      if (pathname === "/api/stories" || pathname.startsWith("/api/stories/")) {
        if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
        try {
          if (pathname === "/api/stories") {
            return sendJson(res, 200, await listStories(storyIndex));
          }
          // id is <category>/<name> — everything after /api/stories/
          const id = decodeURIComponent(pathname.slice("/api/stories/".length));
          return sendJson(res, 200, await getStory(storyIndex, { id }));
        } catch (err) {
          if (err instanceof CommandError) return sendJson(res, ERROR_STATUS[err.code], { error: err.message });
          throw err;
        }
      }
      if (pathname === "/api/artifacts" || pathname.startsWith("/api/artifacts/")) {
        if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
        try {
          if (pathname === "/api/artifacts") {
            return sendJson(res, 200, await listArtifacts(index, Object.fromEntries(url.searchParams)));
          }
          return sendJson(res, 200, await getArtifact(index, { slug: pathname.slice("/api/artifacts/".length) }));
        } catch (err) {
          if (err instanceof CommandError) return sendJson(res, ERROR_STATUS[err.code], { error: err.message });
          throw err;
        }
      }
      const command = pathname.match(/^\/api\/commands\/([a-z-]+)$/)?.[1];
      const handler = command ? COMMANDS[command] : undefined;
      if (handler) {
        if (req.method !== "POST") return sendJson(res, 405, { error: "method not allowed" });
        // Requiring JSON forces a CORS preflight for cross-origin pages, which we never grant.
        if (!req.headers["content-type"]?.startsWith("application/json")) {
          return sendJson(res, 415, { error: "content-type must be application/json" });
        }
        let body: unknown;
        try {
          body = JSON.parse(await readBody(req));
        } catch {
          return sendJson(res, 400, { error: "invalid JSON body" });
        }
        try {
          const input = typeof body === "object" && body !== null ? body : {};
          const result = await handler.run(root, input);
          index.clearCache();
          storyIndex.clearCache();
          hub.broadcast({ type: "changed", path: "" } satisfies ServerEvent);
          return sendJson(res, handler.status, result);
        } catch (err) {
          if (err instanceof CommandError) {
            console.error(err);
            return sendJson(res, ERROR_STATUS[err.code], { error: err.message });
          }
          throw err;
        }
      }
      if (pathname.startsWith("/api/")) {
        return sendJson(res, 404, { error: "not found" });
      }

      // Static files of the web app, with SPA fallback to index.html.
      const rel = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
      let file = join(webDir, rel);
      if (!file.startsWith(webDir + sep) && file !== webDir) file = join(webDir, "index.html");
      let data: Buffer;
      try {
        data = await readFile(file);
      } catch {
        file = join(webDir, "index.html");
        data = await readFile(file);
      }
      res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
      res.end(data);
    } catch {
      sendJson(res, 500, { error: "internal error (is the web app built? run `npm run build`)" });
    }
  });

  server.on("upgrade", (req, socket) => {
    if (req.url === "/ws") {
      hub.handleUpgrade(req, socket);
      hub.broadcast({ type: "hello" } satisfies ServerEvent);
    } else {
      socket.destroy();
    }
  });

  const stopWatching = watchSpecs(root, (path) => {
    hub.broadcast({ type: "changed", path } satisfies ServerEvent);
  });

  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(options.port, "127.0.0.1", ok);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : options.port;

  return {
    server,
    port,
    close: () =>
      new Promise<void>((ok) => {
        stopWatching();
        hub.closeAll();
        server.close(() => ok());
      }),
  };
}
