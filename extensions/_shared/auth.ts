import type { ModelRegistry } from "@oh-my-pi/pi-coding-agent";

const PROVIDER_ID = "neuralwatt";

/**
 * Get the Neuralwatt API key through OMP's credential resolution.
 *
 * Resolution order:
 * 1. Runtime override (CLI --api-key)
 * 2. Stored provider credential (login / auth file)
 * 3. Environment variable NEURALWATT_API_KEY
 */
export async function getNeuralwattApiKey(
  modelRegistry: ModelRegistry,
): Promise<string | undefined> {
  return modelRegistry.getApiKeyForProvider(PROVIDER_ID);
}
