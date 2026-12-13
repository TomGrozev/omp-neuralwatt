import { DEFAULT_CONFIG } from "./defaults";
import type { NeuralwattApi, ResolvedNeuralwattConfig } from "./types";

export function resolveApi(value: string | undefined): NeuralwattApi {
  if (value === "anthropic-messages" || value === "openai-completions") {
    return value;
  }
  return DEFAULT_CONFIG.provider.api;
}

export function resolveApiBaseUrl(value: string | undefined): string {
  const trimmed = value?.trim().replace(/\/+$/u, "");
  if (!trimmed) {
    return DEFAULT_CONFIG.provider.apiBaseUrl;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return DEFAULT_CONFIG.provider.apiBaseUrl;
    }
  } catch {
    return DEFAULT_CONFIG.provider.apiBaseUrl;
  }
  return trimmed;
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function numberValue(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * Overlay flat plugin settings onto the resolved defaults. Every key is
 * optional: a setting the user never touched keeps its default.
 */
export function resolveSettings(
  values: Record<string, unknown>,
): ResolvedNeuralwattConfig {
  const defaults = DEFAULT_CONFIG;
  const warningPct = numberValue(
    values.freeEnergyWarningPct,
    defaults.quotaWarnings.freeEnergy.warningPct,
  );
  const flexNudgePct = numberValue(
    values.flexNudgePct,
    defaults.visuals.flexNudge.thresholdPct,
  );

  return {
    quotaCommand: {
      enabled: booleanValue(values.quotaCommand, defaults.quotaCommand.enabled),
    },
    energyStatus: booleanValue(values.energyStatus, defaults.energyStatus),
    quotaWarnings: {
      enabled: booleanValue(
        values.quotaWarnings,
        defaults.quotaWarnings.enabled,
      ),
      freeEnergy: {
        enabled: booleanValue(
          values.freeEnergyWarnings,
          defaults.quotaWarnings.freeEnergy.enabled,
        ),
        warningPct: Math.max(0, Math.min(100, warningPct)),
      },
    },
    visuals: {
      workingMessage: booleanValue(
        values.energyWorkingMessage,
        defaults.visuals.workingMessage,
      ),
      sparkline: booleanValue(
        values.energySparkline,
        defaults.visuals.sparkline,
      ),
      freeEnergyBattery: booleanValue(
        values.freeEnergyBattery,
        defaults.visuals.freeEnergyBattery,
      ),
      quotaHistoryTab: booleanValue(
        values.quotaHistoryTab,
        defaults.visuals.quotaHistoryTab,
      ),
      flexNudge: {
        enabled: booleanValue(
          values.flexNudge,
          defaults.visuals.flexNudge.enabled,
        ),
        thresholdPct: Math.max(0, Math.min(100, flexNudgePct)),
      },
      sessionSummary: booleanValue(
        values.sessionSummary,
        defaults.visuals.sessionSummary,
      ),
    },
    provider: {
      api:
        typeof values.api === "string"
          ? resolveApi(values.api)
          : defaults.provider.api,
      apiBaseUrl:
        typeof values.apiBaseUrl === "string"
          ? resolveApiBaseUrl(values.apiBaseUrl)
          : defaults.provider.apiBaseUrl,
    },
  };
}
