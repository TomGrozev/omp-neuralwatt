import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { DEFAULT_CONFIG, type NeuralwattApi } from "../../../../src/config";
import {
  NEURALWATT_CONFIG_UPDATED_EVENT,
  type NeuralwattFeatureId,
} from "../../../../src/events";
import { configLoader } from "../../../_shared/config";
import { checkApiBase, normalizeApiBaseUrlInput } from "./api-base-url";

const API_SURFACES: NeuralwattApi[] = [
  "openai-completions",
  "anthropic-messages",
];
const DONE = "Done";

export interface RegisterNeuralwattSettingsOptions {
  getLoadedFeatures: () => Set<NeuralwattFeatureId>;
}

function emitConfigUpdated(pi: ExtensionAPI): void {
  pi.events.emit(NEURALWATT_CONFIG_UPDATED_EVENT, {
    config: configLoader.getConfig(),
  });
}

function featureRow(label: string, enabled: boolean, loaded: boolean): string {
  return `${label}: ${enabled ? "on" : "off"}${loaded ? "" : " (not loaded)"}`;
}

export function registerNeuralwattSettings(
  pi: ExtensionAPI,
  options: RegisterNeuralwattSettingsOptions,
): void {
  const { getLoadedFeatures } = options;

  pi.registerCommand("neuralwatt:settings", {
    description: "Configure Neuralwatt",
    handler: async (_args, ctx) => {
      while (true) {
        const config = configLoader.getConfig();
        const loaded = getLoadedFeatures();

        const quotaCommandRow = featureRow(
          "Quota command",
          config.quotaCommand.enabled,
          loaded.has("quotaCommand"),
        );
        const quotaWarningsRow = featureRow(
          "Quota warnings",
          config.quotaWarnings.enabled,
          loaded.has("quotaWarnings"),
        );
        const apiRow = `API surface: ${config.provider.api}`;
        const baseUrlRow = `API base URL: ${config.provider.apiBaseUrl}`;

        const choice = await ctx.ui.select("Neuralwatt Settings", [
          quotaCommandRow,
          quotaWarningsRow,
          apiRow,
          baseUrlRow,
          DONE,
        ]);
        if (choice === undefined || choice === DONE) return;

        if (choice === quotaCommandRow || choice === quotaWarningsRow) {
          const next = structuredClone(config);
          if (choice === quotaCommandRow) {
            next.quotaCommand.enabled = !next.quotaCommand.enabled;
          } else {
            next.quotaWarnings.enabled = !next.quotaWarnings.enabled;
          }
          await configLoader.save("global", next);
          emitConfigUpdated(pi);
          continue;
        }

        if (choice === apiRow) {
          const selected = await ctx.ui.select("API surface", API_SURFACES, {
            initialIndex: API_SURFACES.indexOf(config.provider.api),
          });
          const api = API_SURFACES.find((value) => value === selected);
          if (!api || api === config.provider.api) continue;
          const next = structuredClone(config);
          next.provider.api = api;
          await configLoader.save("global", next);
          emitConfigUpdated(pi);
          ctx.ui.notify("Run /reload to apply the new provider API", "info");
          continue;
        }

        if (choice === baseUrlRow) {
          const raw = await ctx.ui.input(
            "API base URL",
            config.provider.apiBaseUrl,
          );
          if (raw === undefined) continue;
          const base = normalizeApiBaseUrlInput(raw);
          if (base) {
            const error = await checkApiBase(base);
            if (error) {
              ctx.ui.notify(error, "error");
              continue;
            }
          }
          const next = structuredClone(config);
          next.provider.apiBaseUrl = base || DEFAULT_CONFIG.provider.apiBaseUrl;
          await configLoader.save("global", next);
          emitConfigUpdated(pi);
        }
      }
    },
  });
}
