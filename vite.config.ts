import { defineConfig } from "vitest/config";

const API_PORT = Number(process.env.GRAPH_SPECS_PORT ?? 4321);

// The web app lives in src/web and is built into dist/web,
// where the server picks it up and serves it statically.
export default defineConfig({
  root: "src/web",
  esbuild: { jsx: "automatic" },
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    proxy: {
      // Keys are prefix matches (a plain "/api" would also catch the module /api.ts), so they are anchored regexes.
      "^/api/": `http://localhost:${API_PORT}`,
      "^/ws$": { target: `ws://localhost:${API_PORT}`, ws: true },
    },
  },
  test: {
    root: ".",
    include: ["src/**/*.test.ts"],
  },
});
