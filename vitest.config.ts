import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const HTML_SHIM = fileURLToPath(
  new URL("./vitest.html-shim.ts", import.meta.url),
);

const htmlShim = {
  name: "omp-html-shim",
  enforce: "pre" as const,
  // Resolved before Vite's import analysis sees the raw HTML as JS.
  resolveId(source: string) {
    return source.endsWith(".html") ? HTML_SHIM : null;
  },
};

// OMP ships prompts as `import text from "./x.md" with { type: "text" }`. Bun
// resolves that natively; Vite instead parses the file as JS.
const textAssets = {
  name: "omp-text-assets",
  enforce: "pre" as const,
  async load(id: string) {
    const path = id.split("?")[0];
    if (!path?.endsWith(".md")) return null;
    const text = await readFile(path, "utf8");
    return `export default ${JSON.stringify(text)};`;
  },
};

export default defineConfig({
  plugins: [htmlShim, textAssets],
  // OMP imports Bun built-ins (`import { YAML } from "bun"`); alias them to
  // the local stand-ins so the graph loads under Node.
  resolve: {
    alias: [
      {
        find: "bun:ffi",
        replacement: fileURLToPath(
          new URL("./vitest.bun-ffi-shim.ts", import.meta.url),
        ),
      },
      {
        find: "bun:sqlite",
        replacement: fileURLToPath(
          new URL("./vitest.bun-sqlite-shim.ts", import.meta.url),
        ),
      },
      {
        find: "bun",
        replacement: fileURLToPath(
          new URL("./vitest.bun-shim.ts", import.meta.url),
        ),
      },
    ],
  },
  test: {
    setupFiles: ["./vitest.setup.ts"],
    // OMP packages read `import.meta.dir` and other Bun globals; inlining them
    // lets the `define` below reach their sources.
    server: { deps: { inline: [/@oh-my-pi\//] } },
  },
  // OMP is a Bun package; a few modules read `import.meta.dir` for optional
  // trace/log paths. Node leaves it undefined, so pin a harmless directory.
  define: {
    "import.meta.dir": JSON.stringify(process.cwd()),
  },
});
