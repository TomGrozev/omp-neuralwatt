import type { ResolvedNeuralwattConfig } from "./types";

export const NEURALWATT_API_BASE_URL = "https://api.neuralwatt.com/v1";
export const DEFAULT_CONFIG: ResolvedNeuralwattConfig = {
  quotaCommand: {
    enabled: true,
  },
  energyStatus: true,
  quotaWarnings: {
    enabled: true,
    freeEnergy: {
      enabled: true,
      warningPct: 20,
    },
  },
  visuals: {
    workingMessage: true,
    sparkline: true,
    freeEnergyBattery: true,
    quotaHistoryTab: true,
    flexNudge: {
      enabled: true,
      thresholdPct: 20,
    },
    sessionSummary: true,
  },
  provider: {
    api: "openai-completions",
    apiBaseUrl: NEURALWATT_API_BASE_URL,
  },
};
