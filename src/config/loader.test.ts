import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "./defaults";
import { ConfigLoader, resolveApi, resolveApiBaseUrl } from "./loader";
import type { NeuralwattConfig, ResolvedNeuralwattConfig } from "./types";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function tempProject(content: string | null): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "neuralwatt-loader-"));
  tempDirs.push(dir);
  if (content !== null) {
    const configDir = join(dir, ".omp", "extensions");
    await mkdir(configDir, { recursive: true });
    await writeFile(join(configDir, "neuralwatt.json"), content, "utf-8");
  }
  return dir;
}

function localLoader(): ConfigLoader<
  NeuralwattConfig,
  ResolvedNeuralwattConfig
> {
  return new ConfigLoader<NeuralwattConfig, ResolvedNeuralwattConfig>(
    "neuralwatt",
    DEFAULT_CONFIG,
    { scopes: ["local"] },
  );
}

async function inDir<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    return await run();
  } finally {
    process.chdir(cwd);
  }
}

describe("resolveApi", () => {
  it("defaults to openai-completions", () => {
    expect(DEFAULT_CONFIG.provider.api).toBe("openai-completions");
    expect(resolveApi(undefined)).toBe("openai-completions");
  });

  it("accepts the two known apis", () => {
    expect(resolveApi("openai-completions")).toBe("openai-completions");
    expect(resolveApi("anthropic-messages")).toBe("anthropic-messages");
  });

  it("falls back to the default for unknown values", () => {
    expect(resolveApi("responses")).toBe("openai-completions");
    expect(resolveApi("")).toBe("openai-completions");
  });
});

describe("resolveApiBaseUrl", () => {
  it("defaults when unset", () => {
    expect(resolveApiBaseUrl(undefined)).toBe(
      DEFAULT_CONFIG.provider.apiBaseUrl,
    );
    expect(resolveApiBaseUrl("")).toBe(DEFAULT_CONFIG.provider.apiBaseUrl);
    expect(resolveApiBaseUrl("   ")).toBe(DEFAULT_CONFIG.provider.apiBaseUrl);
  });

  it("trims whitespace and trailing slashes", () => {
    expect(resolveApiBaseUrl("https://gw.example/v1/")).toBe(
      "https://gw.example/v1",
    );
    expect(resolveApiBaseUrl("  https://gw.example/v1  ")).toBe(
      "https://gw.example/v1",
    );
  });

  it("accepts http and https", () => {
    expect(resolveApiBaseUrl("http://localhost:8080/v1")).toBe(
      "http://localhost:8080/v1",
    );
  });

  it("falls back for non-http and unparseable values", () => {
    expect(resolveApiBaseUrl("ftp://gw.example")).toBe(
      DEFAULT_CONFIG.provider.apiBaseUrl,
    );
    expect(resolveApiBaseUrl("not a url")).toBe(
      DEFAULT_CONFIG.provider.apiBaseUrl,
    );
  });
});

describe("ConfigLoader", () => {
  it("merges the local config over the defaults", async () => {
    const dir = await tempProject(
      JSON.stringify({ provider: { api: "anthropic-messages" } }),
    );

    await inDir(dir, async () => {
      const loader = localLoader();
      await loader.load();

      const config = loader.getConfig();
      expect(config.provider.api).toBe("anthropic-messages");
      expect(config.provider.apiBaseUrl).toBe(
        DEFAULT_CONFIG.provider.apiBaseUrl,
      );
      expect(config.quotaCommand.enabled).toBe(true);
      expect(loader.getEnabledScopes()).toEqual(["local"]);
      expect(loader.getRawConfig("local")).toEqual({
        provider: { api: "anthropic-messages" },
      });
      expect(loader.drainMessages()).toEqual([]);
    });
  });

  it("walks up to the nearest .omp directory", async () => {
    const dir = await tempProject(
      JSON.stringify({ provider: { api: "anthropic-messages" } }),
    );
    const nested = join(dir, "packages", "app");
    await mkdir(nested, { recursive: true });

    await inDir(nested, async () => {
      const loader = localLoader();
      await loader.load();
      expect(loader.getConfig().provider.api).toBe("anthropic-messages");
    });
  });

  it("falls back to the defaults when the file is missing", async () => {
    const dir = await tempProject(null);

    await inDir(dir, async () => {
      const loader = localLoader();
      await loader.load();
      expect(loader.getConfig()).toEqual(DEFAULT_CONFIG);
      expect(loader.drainMessages()).toEqual([]);
    });
  });

  it("records a message and keeps defaults for malformed JSON", async () => {
    const dir = await tempProject('{"quotaCommand":');

    await inDir(dir, async () => {
      const loader = localLoader();
      await loader.load();
      expect(loader.getConfig()).toEqual(DEFAULT_CONFIG);
      const messages = loader.drainMessages();
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatch(/Failed to parse config/u);
    });
  });

  it("saves pretty JSON with a trailing newline and keeps $schema", async () => {
    const dir = await tempProject(
      JSON.stringify({
        $schema: "https://example.com/neuralwatt.schema.json",
        provider: { api: "anthropic-messages" },
      }),
    );
    const filePath = join(dir, ".omp", "extensions", "neuralwatt.json");

    await inDir(dir, async () => {
      const loader = localLoader();
      await loader.load();
      const config = loader.getConfig();
      await loader.save("local", {
        ...config,
        provider: { ...config.provider, api: "openai-completions" },
      });
    });

    const raw = await readFile(filePath, "utf-8");
    expect(raw.endsWith("\n")).toBe(true);
    expect(raw).toContain(
      '"$schema": "https://example.com/neuralwatt.schema.json"',
    );
    expect(JSON.parse(raw)).toMatchObject({
      provider: { api: "openai-completions" },
    });
  });

  it("ignores saving to a scope that is not enabled", async () => {
    const dir = await tempProject(null);

    await inDir(dir, async () => {
      const loader = localLoader();
      await loader.load();
      await expect(
        loader.save("global", loader.getConfig()),
      ).resolves.toBeUndefined();
    });
  });
});
