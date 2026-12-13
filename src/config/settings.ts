import { getPluginSettings } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/loader";
import { DEFAULT_CONFIG } from "./defaults";
import { resolveSettings } from "./resolve";
import type { ResolvedNeuralwattConfig } from "./types";

/** Plugin name the host keys settings by: the npm package name. */
export const NEURALWATT_PLUGIN_NAME = "omp-neuralwatt";

let cached: ResolvedNeuralwattConfig | undefined;

/**
 * The settings every extension shares. Extensions call {@link loadSettings}
 * in their entry point; the synchronous accessor then serves provider
 * registration, catalog fetches, and quota requests.
 */
export function currentSettings(): ResolvedNeuralwattConfig {
  return cached ?? DEFAULT_CONFIG;
}

export function configuredApiBaseUrl(): string {
  return currentSettings().provider.apiBaseUrl;
}

/** Read the host's plugin settings (global lock plus project overrides). */
export async function loadSettings(
  cwd: string = process.cwd(),
): Promise<ResolvedNeuralwattConfig> {
  const stored = await getPluginSettings(NEURALWATT_PLUGIN_NAME, cwd);
  cached = resolveSettings(stored);
  return cached;
}

export function resetSettingsCache(): void {
  cached = undefined;
}
