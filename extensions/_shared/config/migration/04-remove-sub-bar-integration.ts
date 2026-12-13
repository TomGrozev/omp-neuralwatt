import type { Migration } from "../loader";

interface PreRemovalNeuralwattConfig {
  $schema?: string;
  quotaCommand?: { enabled?: boolean };
  quotaWarnings?: { enabled?: boolean };
  subBarIntegration?: { enabled?: boolean };
  provider?: {
    api?: string;
    apiBaseUrl?: string;
    includeLegacyModelIds?: boolean;
    includeEarlyAccessModels?: boolean;
  };
}

export const removeSubBarIntegrationMigration: Migration<PreRemovalNeuralwattConfig> =
  {
    name: "remove-sub-bar-integration",
    version: "0.18.0",
    shouldRun: (config) => config.subBarIntegration !== undefined,
    message:
      "[neuralwatt] The built-in sub-bar integration was removed; this extension no longer ships a status-bar integration.",
    run: (config) => {
      if (config.subBarIntegration === undefined) return config;

      const { subBarIntegration: _removed, ...rest } = config;
      return rest;
    },
  };
