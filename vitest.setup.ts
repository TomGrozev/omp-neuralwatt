import { createHash } from "node:crypto";

// OMP's runtime is Bun, and `@oh-my-pi` reads `Bun.env` at module load and
// `Bun.hash` per request. Vitest runs on Node, so give the import graph the
// globals it touches before any test module loads.
const globalWithBun = globalThis as {
  Bun?: {
    env: Record<string, string | undefined>;
    hash: (input: string) => number;
  };
};
globalWithBun.Bun ??= {
  env: process.env,
  // Bun.hash is xxHash64; tests only need a stable, cheap digest.
  hash: (input: string) => {
    const digest = createHash("sha256").update(input).digest();
    return digest.readUInt32BE(0);
  },
};
