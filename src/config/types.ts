export interface NeuralwattQuotaCommandConfig {
  /** Show the quota command (/neuralwatt:quota). */
  enabled?: boolean;
}
export interface NeuralwattFreeEnergyWarningsConfig {
  /** Warn when the daily free-energy allowance runs low. */
  enabled?: boolean;
  /** Remaining-percentage threshold for the first warning. */
  warningPct?: number;
}

export interface NeuralwattQuotaWarningsConfig {
  /** Show quota warnings when credits or energy are low. */
  enabled?: boolean;
  freeEnergy?: NeuralwattFreeEnergyWarningsConfig;
}

/**
 * Neuralwatt serves every chat model twice: on an OpenAI-compatible
 * `chat/completions` endpoint and on a vLLM-backed Anthropic-compatible
 * `POST /v1/messages` endpoint. Exactly one serves the provider at a time.
 */
export type NeuralwattApi = "openai-completions" | "anthropic-messages";

export interface ResolvedNeuralwattConfig {
  quotaCommand: {
    enabled: boolean;
  };
  energyStatus: boolean;
  quotaWarnings: {
    enabled: boolean;
    freeEnergy: {
      enabled: boolean;
      warningPct: number;
    };
  };
  visuals: {
    /** Live session energy in the streaming spinner text. */
    workingMessage: boolean;
    /** One-line per-turn energy sparkline widget above the editor. */
    sparkline: boolean;
    /** Daily free-energy battery in the footer. */
    freeEnergyBattery: boolean;
    /** 30-day free-energy history tab in /neuralwatt:quota. */
    quotaHistoryTab: boolean;
    /** Suggest the -flex variant (with a shortcut) when quota runs low. */
    flexNudge: {
      enabled: boolean;
      /** Remaining-percentage threshold that shows the nudge. */
      thresholdPct: number;
    };
    /** Energy/cost summary notification when the session ends. */
    sessionSummary: boolean;
  };

  provider: {
    api: NeuralwattApi;
    apiBaseUrl: string;
  };
}
