import { existsSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { getAgentDir } from "@oh-my-pi/pi-utils";
import packageJson from "../../../package.json";
import { DEFAULT_CONFIG } from "../../../src/config/defaults";
import { resolveApi, resolveApiBaseUrl } from "../../../src/config/resolve";
import type {
  NeuralwattConfig,
  ResolvedNeuralwattConfig,
} from "../../../src/config/types";
import { migrations } from "./migration";

export type ConfigScope = "global" | "local";

export interface MigrationContext {
  filePath: string;
  appliedMigrations: string[];
  fromVersion: string;
  toVersion: string;
}

export interface Migration<T> {
  name: string;
  version: string;
  shouldRun?: (config: T, context: MigrationContext) => boolean;
  message?: string;
  run: (
    config: T,
    filePath: string,
    context: MigrationContext,
  ) => T | Promise<T>;
}

interface ConfigLoaderOptions<R> {
  migrations?: Migration<object>[];
  scopes?: ConfigScope[];
  afterMerge?: (config: R) => R;
}

const SEMVER_PATTERN = /^(\d{1,15})(?:\.(\d{1,15}))?(?:\.(\d{1,15}))?$/;

function parseSemver(value: string): [number, number, number] {
  const match = SEMVER_PATTERN.exec(value.trim());
  if (!match) return [0, 0, 0];
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

function compareSemver(a: string, b: string): number {
  const left = parseSemver(a);
  const right = parseSemver(b);
  for (const index of [0, 1, 2] as const) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function readVersion(config: unknown): string {
  if (config && typeof config === "object") {
    const value = (config as Record<string, unknown>).version;
    if (typeof value === "string") return value;
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }
  return "0.0.0";
}

/**
 * Walk up from `cwd` to the nearest directory containing a `.omp` directory.
 * Falls back to `<cwd>/.omp` so the local scope still has a writable path
 * when no project marker exists yet.
 */
function findLocalConfigPath(extensionName: string, cwd: string): string {
  const start = resolve(cwd);
  let dir = start;

  while (true) {
    const ompDir = join(dir, ".omp");
    if (existsSync(ompDir) && statSync(ompDir).isDirectory()) {
      return join(ompDir, "extensions", `${extensionName}.json`);
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return join(start, ".omp", "extensions", `${extensionName}.json`);
    }
    dir = parent;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/**
 * Deep-merge plain objects (defaults -> global -> local). Arrays and
 * primitives replace the previous value; `undefined` leaves it untouched.
 */
function deepMerge(target: object, source: object): void {
  const targetRecord = target as Record<string, unknown>;
  const sourceRecord = source as Record<string, unknown>;
  for (const key in sourceRecord) {
    const value = sourceRecord[key];
    if (value === undefined) continue;
    if (isPlainObject(value)) {
      if (!isPlainObject(targetRecord[key])) targetRecord[key] = {};
      deepMerge(targetRecord[key] as object, value);
    } else {
      targetRecord[key] = value;
    }
  }
}

/**
 * Fill in every field the rest of the code reads. Migrations already
 * normalized the on-disk shape, so this only merges partial sections with
 * the defaults.
 */
function normalizeResolvedConfig(
  resolved: ResolvedNeuralwattConfig,
): ResolvedNeuralwattConfig {
  const config = resolved as Partial<ResolvedNeuralwattConfig>;

  return {
    quotaCommand: {
      enabled:
        config.quotaCommand?.enabled ?? DEFAULT_CONFIG.quotaCommand.enabled,
    },
    quotaWarnings: {
      enabled:
        config.quotaWarnings?.enabled ?? DEFAULT_CONFIG.quotaWarnings.enabled,
      freeEnergy: {
        enabled:
          config.quotaWarnings?.freeEnergy?.enabled ??
          DEFAULT_CONFIG.quotaWarnings.freeEnergy.enabled,
        warningPct:
          config.quotaWarnings?.freeEnergy?.warningPct === undefined
            ? DEFAULT_CONFIG.quotaWarnings.freeEnergy.warningPct
            : Math.max(
                0,
                Math.min(100, config.quotaWarnings.freeEnergy.warningPct),
              ),
      },
    },
    hostedTools: config.hostedTools,
    provider: {
      api: resolveApi(config.provider?.api),
      apiBaseUrl: resolveApiBaseUrl(config.provider?.apiBaseUrl),
    },
  };
}

export function hostedToolsOptOut(): boolean {
  try {
    return configLoader.getConfig().hostedTools?.enabled === false;
  } catch {
    return false;
  }
}

export function configuredApiBaseUrl(): string {
  try {
    return configLoader.getConfig().provider.apiBaseUrl;
  } catch {
    return DEFAULT_CONFIG.provider.apiBaseUrl;
  }
}

/**
 * JSON config loader with scoped files, deep merging, and versioned
 * migrations.
 *
 * Global: `<getAgentDir()>/extensions/<name>.json`
 * Local:  nearest ancestor `.omp/extensions/<name>.json` from cwd
 */
export class ConfigLoader<T extends object, R extends object> {
  private globalConfig: T | null = null;
  private localConfig: T | null = null;
  private resolved: R | null = null;
  private localPath: string | null = null;
  private pendingMessages: string[] = [];
  private readonly schemas = new Map<ConfigScope, string>();

  private readonly scopes: ConfigScope[];
  private readonly name: string;
  private readonly defaults: R;
  private readonly migrations: Migration<object>[];
  private readonly afterMerge: ((config: R) => R) | undefined;

  constructor(name: string, defaults: R, options?: ConfigLoaderOptions<R>) {
    this.scopes = options?.scopes ?? ["global", "local"];
    this.name = name;
    this.defaults = defaults;
    this.migrations = options?.migrations ?? [];
    this.afterMerge = options?.afterMerge;
  }

  async load(): Promise<void> {
    this.globalConfig = null;
    this.localConfig = null;
    this.schemas.clear();
    this.localPath = this.scopes.includes("local")
      ? findLocalConfigPath(this.name, process.cwd())
      : null;

    if (this.scopes.includes("global")) {
      this.globalConfig = await this.readFile(this.globalPath(), "global");
      if (this.globalConfig) {
        this.globalConfig = await this.applyMigrations(
          this.globalConfig,
          this.globalPath(),
          "global",
        );
      }
    }

    if (this.localPath) {
      this.localConfig = await this.readFile(this.localPath, "local");
      if (this.localConfig) {
        this.localConfig = await this.applyMigrations(
          this.localConfig,
          this.localPath,
          "local",
        );
      }
    }

    this.resolved = this.merge();
  }

  getConfig(): R {
    if (!this.resolved) {
      throw new Error("Config not loaded. Call load() first.");
    }
    return this.resolved;
  }

  getRawConfig(scope?: ConfigScope): unknown {
    if (scope === "global") return this.globalConfig;
    if (scope === "local") return this.localConfig;
    return {
      global: this.globalConfig,
      local: this.localConfig,
    };
  }

  getEnabledScopes(): ConfigScope[] {
    return [...this.scopes];
  }

  drainMessages(): string[] {
    return this.pendingMessages.splice(0);
  }

  async save(scope: ConfigScope, config: R): Promise<void> {
    if (!this.scopes.includes(scope)) return;

    const path =
      scope === "global" ? this.globalPath() : this.localConfigPath();
    await this.writeFile(path, config, this.schemas.get(scope));

    if (scope === "global") this.globalConfig = config as unknown as T;
    else this.localConfig = config as unknown as T;
    this.resolved = this.merge();
  }

  private globalPath(): string {
    return resolve(getAgentDir(), "extensions", `${this.name}.json`);
  }

  private localConfigPath(): string {
    this.localPath ??= findLocalConfigPath(this.name, process.cwd());
    return this.localPath;
  }

  private async readFile(path: string, scope: ConfigScope): Promise<T | null> {
    let content: string;
    try {
      content = await readFile(path, "utf-8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        this.pendingMessages.push(
          `[settings] Failed to read config ${path}: ${error}`,
        );
      }
      return null;
    }

    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      if (parsed && typeof parsed.$schema === "string") {
        this.schemas.set(scope, parsed.$schema);
      }
      const { $schema: _schema, ...rest } = parsed;
      return rest as T;
    } catch (error) {
      this.pendingMessages.push(
        `[settings] Failed to parse config ${path}: ${error}`,
      );
      return null;
    }
  }

  private async applyMigrations(
    config: T,
    filePath: string,
    scope: ConfigScope,
  ): Promise<T> {
    let current: object = config;
    let changed = false;
    let version = readVersion(config);
    const appliedMigrations: string[] = [];

    for (const migration of this.migrations) {
      const context: MigrationContext = {
        filePath,
        appliedMigrations,
        fromVersion: version,
        toVersion: migration.version,
      };
      const shouldRun = migration.shouldRun
        ? migration.shouldRun(current, context)
        : compareSemver(version, migration.version) < 0;
      if (!shouldRun) continue;

      try {
        current = await migration.run(current, filePath, context);
      } catch (error) {
        this.pendingMessages.push(
          `[settings] Migration "${migration.name}" failed for ${filePath}: ${error}`,
        );
        break;
      }

      changed = true;
      appliedMigrations.push(migration.name);
      if (compareSemver(migration.version, version) > 0) {
        version = migration.version;
      }
      if (migration.message) {
        this.pendingMessages.push(migration.message);
      }
    }

    if (!changed) return current as T;

    const stamped = { ...current, version: packageJson.version };
    try {
      await this.writeFile(filePath, stamped, this.schemas.get(scope));
    } catch (error) {
      this.pendingMessages.push(
        `[settings] Failed to save migrated config to ${filePath}: ${error}`,
      );
    }
    return stamped as T;
  }

  private merge(): R {
    const merged = structuredClone(this.defaults);
    if (this.globalConfig) deepMerge(merged, this.globalConfig);
    if (this.localConfig) deepMerge(merged, this.localConfig);
    return this.afterMerge ? this.afterMerge(merged) : merged;
  }

  private async writeFile(
    path: string,
    config: object,
    schema: string | undefined,
  ): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const output = schema ? { $schema: schema, ...config } : config;
    await writeFile(path, `${JSON.stringify(output, null, 2)}\n`, "utf-8");
  }
}

export const configLoader = new ConfigLoader<
  NeuralwattConfig,
  ResolvedNeuralwattConfig
>("neuralwatt", DEFAULT_CONFIG, {
  migrations,
  afterMerge: normalizeResolvedConfig,
});
