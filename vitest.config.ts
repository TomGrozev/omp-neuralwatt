import { readFile } from "node:fs/promises";
import { defineConfig } from "vitest/config";

// OMP ships prompts and its OAuth page as `import text from "./x.md" with
// { type: "text" }`. Bun resolves that natively; Vite instead parses the file
// as JS. Load them as text modules so the `@oh-my-pi/pi-ai` entry graph is
// importable in tests.
const TEXT_ASSET_RE = /\.(html|md)$/;
const textAssets = {
  name: "omp-text-assets",
  enforce: "pre" as const,
  async load(id: string) {
    const path = id.split("?")[0];
    if (!path || !TEXT_ASSET_RE.test(path)) return null;
    const text = await readFile(path, "utf8");
    return `export default ${JSON.stringify(text)};`;
  },
};

export default defineConfig({
  plugins: [textAssets],
  // OMP is a Bun package; a few modules read `import.meta.dir` for optional
  // trace/log paths. Node leaves it undefined, so pin a harmless directory.
  define: {
    "import.meta.dir": JSON.stringify(process.cwd()),
  },
});
