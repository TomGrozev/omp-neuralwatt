import type { ExtensionAPI, ModelRegistry } from "@oh-my-pi/pi-coding-agent";
import {
  configuredApiBaseUrl,
  currentSettings,
  loadSettings,
} from "../../src/config/settings";
import {
  NEURALWATT_QUOTAS_REQUEST_EVENT,
  NEURALWATT_QUOTAS_UPDATED_EVENT,
  type NeuralwattQuotasUpdatedPayload,
} from "../../src/events";
import {
  fetchNeuralwattModels,
  fetchQuotas,
} from "../../src/lib/neuralwatt-api";
import { buildNeuralwattProviderModels } from "../../src/models";
import { updateQuotasFromSseComment } from "../../src/sse-quotas";
import type { NeuralwattStreamCallbacks } from "../../src/stream-simple";
import type { NeuralwattQuotas } from "../../src/types/quota-api";
import { getNeuralwattApiKey } from "../_shared/auth";
import { registerNeuralwattProviderForOmp } from "./omp";
import { buildQuotasFromHeaders, fetchRequestedQuotas } from "./quota-store";

const HEADER_EMIT_THROTTLE_MS = 5_000;

function registerNeuralwattProvider(
  pi: ExtensionAPI,
  streamCallbacks: NeuralwattStreamCallbacks,
): void {
  const staticModels = buildNeuralwattProviderModels();
  const fetchApiModels = async (
    apiKey: string | undefined,
    signal?: AbortSignal,
  ) => {
    const result = await fetchNeuralwattModels(
      apiKey,
      configuredApiBaseUrl(),
      signal,
    );
    if (!result.success) {
      throw new Error("Neuralwatt models API request failed");
    }
    return result.data;
  };

  registerNeuralwattProviderForOmp(pi, {
    staticModels,
    api: currentSettings().provider.api,
    apiBaseUrl: configuredApiBaseUrl(),
    fetchApiModels,
    streamCallbacks,
  });
}

export default async function (pi: ExtensionAPI) {
  await loadSettings();

  let latestQuotas: NeuralwattQuotas | undefined;

  let lastSseEmitAt = 0;

  const handleSseQuota = (line: string) => {
    const now = Date.now();
    if (now - lastSseEmitAt < HEADER_EMIT_THROTTLE_MS) return;

    const quotas = updateQuotasFromSseComment(latestQuotas, line);
    if (!quotas || quotas === latestQuotas) return;

    lastSseEmitAt = now;
    emitQuotas(quotas, "sse");
  };

  registerNeuralwattProvider(pi, {
    onSseQuota: handleSseQuota,
    // The stream wrapper rewrites 429 error bodies in place, so there is no
    // pending rate-limit detail for the extension to retain.
    onRateLimit: () => {},
  });

  let lastHeaderEmitAt = 0;
  let quotaRequestInFlight = false;

  function emitQuotas(
    quotas: NeuralwattQuotas,
    source: NeuralwattQuotasUpdatedPayload["source"],
  ): void {
    const now = Date.now();
    if (source === "header" && now - lastHeaderEmitAt < HEADER_EMIT_THROTTLE_MS)
      return;
    if (source === "header") lastHeaderEmitAt = now;
    latestQuotas = quotas;
    pi.events.emit(NEURALWATT_QUOTAS_UPDATED_EVENT, { quotas, source });
  }

  let currentModelRegistry: ModelRegistry | undefined;

  pi.on("after_provider_response", (event, ctx) => {
    if (ctx.model?.provider !== "neuralwatt") return;

    const quotas = buildQuotasFromHeaders(event.headers);
    if (!quotas) return;
    emitQuotas(quotas, "header");
  });

  pi.events.on(NEURALWATT_QUOTAS_REQUEST_EVENT, async () => {
    if (quotaRequestInFlight) return;
    quotaRequestInFlight = true;
    try {
      const apiKey = currentModelRegistry
        ? await getNeuralwattApiKey(currentModelRegistry)
        : undefined;
      const quotas = await fetchRequestedQuotas(apiKey);
      if (quotas) emitQuotas(quotas, "api");
    } finally {
      quotaRequestInFlight = false;
    }
  });

  pi.on("session_start", async (_event, ctx) => {
    currentModelRegistry = ctx.modelRegistry;

    if (ctx.model?.provider !== "neuralwatt") return;
    const apiKey = await getNeuralwattApiKey(ctx.modelRegistry);
    if (!apiKey) return;
    const quotaResult = await fetchQuotas(apiKey, configuredApiBaseUrl());
    if (quotaResult.success) emitQuotas(quotaResult.data.quotas, "api");
  });

  pi.on("session_shutdown", () => {
    currentModelRegistry = undefined;
  });
}
