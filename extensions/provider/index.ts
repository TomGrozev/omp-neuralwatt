import type {
  ExtensionAPI,
  ExtensionContext,
  ModelRegistry,
} from "@oh-my-pi/pi-coding-agent";
import {
  configuredApiBaseUrl,
  currentSettings,
  loadSettings,
} from "../../src/config/settings";
import { NEURALWATT_PROVIDER_ID } from "../../src/constants";
import {
  NEURALWATT_QUOTAS_REQUEST_EVENT,
  NEURALWATT_QUOTAS_UPDATED_EVENT,
  type NeuralwattQuotasUpdatedPayload,
  parseQuotaHeaders,
} from "../../src/events";
import {
  fetchNeuralwattModels,
  fetchQuotas,
} from "../../src/lib/neuralwatt-api";
import { buildNeuralwattProviderModels } from "../../src/models";
import {
  parseSseEnergyKwh,
  updateQuotasFromSseComment,
} from "../../src/sse-quotas";
import type { NeuralwattStreamCallbacks } from "../../src/stream-simple";
import type { NeuralwattQuotas } from "../../src/types/quota-api";
import { formatKwh } from "../../src/utils/quota-format";
import { getNeuralwattApiKey } from "../_shared/auth";
import { registerNeuralwattProviderForOmp } from "./omp";
import { buildQuotasFromHeaders, fetchRequestedQuotas } from "./quota-store";
import {
  formatFreeEnergyBattery,
  formatSessionSummary,
  formatSparkline,
  formatWorkingMessage,
} from "./visuals";

const HEADER_EMIT_THROTTLE_MS = 5_000;
const ENERGY_STATUS_KEY = "neuralwatt-energy";
const ENERGY_STATUS_THROTTLE_MS = 1_000;
const BATTERY_STATUS_KEY = "neuralwatt-battery";
const SPARKLINE_WIDGET_KEY = "neuralwatt-sparkline";
/** Turns the sparkline window keeps. */
const SPARKLINE_TURNS = 20;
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

  let sessionEnergyKwh = 0;
  let sessionCostUsd = 0;
  let sessionCacheSavingsUsd = 0;
  let turnEnergyKwh = 0;
  let turnEnergyHistory: number[] = [];
  let latestQuotas: NeuralwattQuotas | undefined;
  let uiCtx: ExtensionContext | undefined;
  let lastEnergyStatusAt = 0;
  let lastWorkingMessageAt = 0;
  let summaryShown = false;

  /** The session ctx while Neuralwatt is the live model and `enabled` is on. */
  function activeUi(enabled: boolean): ExtensionContext | undefined {
    const ctx = uiCtx;
    if (!ctx || !enabled || ctx.model?.provider !== NEURALWATT_PROVIDER_ID) {
      return undefined;
    }
    return ctx;
  }

  function renderEnergyStatus(force = false): void {
    const ctx = activeUi(currentSettings().energyStatus);
    if (!ctx) {
      uiCtx?.ui.setStatus(ENERGY_STATUS_KEY, undefined);
      return;
    }
    if (sessionEnergyKwh <= 0) return;
    const now = Date.now();
    if (!force && now - lastEnergyStatusAt < ENERGY_STATUS_THROTTLE_MS) {
      return;
    }
    lastEnergyStatusAt = now;
    ctx.ui.setStatus(
      ENERGY_STATUS_KEY,
      `energy ${formatKwh(sessionEnergyKwh)} this session`,
    );
  }

  function renderWorkingMessage(): void {
    const ctx = activeUi(currentSettings().visuals.workingMessage);
    if (!ctx || sessionEnergyKwh <= 0) return;
    const now = Date.now();
    if (now - lastWorkingMessageAt < ENERGY_STATUS_THROTTLE_MS) return;
    lastWorkingMessageAt = now;
    ctx.ui.setWorkingMessage(formatWorkingMessage(sessionEnergyKwh));
  }

  function renderSparkline(): void {
    const ctx = activeUi(currentSettings().visuals.sparkline);
    if (!ctx || turnEnergyHistory.length === 0) {
      uiCtx?.ui.setWidget(SPARKLINE_WIDGET_KEY, undefined);
      return;
    }
    ctx.ui.setWidget(
      SPARKLINE_WIDGET_KEY,
      [formatSparkline(turnEnergyHistory, sessionEnergyKwh)],
      { placement: "aboveEditor" },
    );
  }

  function renderBattery(): void {
    const ctx = activeUi(currentSettings().visuals.freeEnergyBattery);
    const block = latestQuotas?.daily_free_energy;
    const battery =
      ctx && block
        ? formatFreeEnergyBattery(
            block,
            Date.now(),
            currentSettings().quotaWarnings.freeEnergy.warningPct,
          )
        : undefined;
    if (!ctx || !battery) {
      uiCtx?.ui.setStatus(BATTERY_STATUS_KEY, undefined);
      return;
    }
    ctx.ui.setStatus(
      BATTERY_STATUS_KEY,
      battery.severity
        ? ctx.ui.theme.fg(battery.severity, battery.text)
        : battery.text,
    );
  }

  function notifySessionSummary(ctx: ExtensionContext | undefined): boolean {
    if (
      !ctx ||
      !currentSettings().visuals.sessionSummary ||
      sessionEnergyKwh <= 0
    ) {
      return false;
    }
    const text = formatSessionSummary({
      energyKwh: sessionEnergyKwh,
      costUsd: sessionCostUsd,
      cacheSavingsUsd: sessionCacheSavingsUsd,
    });
    if (!text) return false;
    ctx.ui.notify(text);
    return true;
  }

  let lastSseEmitAt = 0;

  const handleSseQuota = (line: string) => {
    const energyKwh = parseSseEnergyKwh(line);
    if (energyKwh !== undefined) {
      sessionEnergyKwh += energyKwh;
      turnEnergyKwh += energyKwh;
      renderEnergyStatus();
      renderWorkingMessage();
    }

    const quotas = updateQuotasFromSseComment(latestQuotas, line);
    if (!quotas || quotas === latestQuotas) return;
    // Keep the local snapshot current even when the emit below is throttled;
    // otherwise the next comment is applied to a stale copy.
    latestQuotas = quotas;

    const now = Date.now();
    if (now - lastSseEmitAt < HEADER_EMIT_THROTTLE_MS) return;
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
    renderBattery();
    pi.events.emit(NEURALWATT_QUOTAS_UPDATED_EVENT, { quotas, source });
  }

  let currentModelRegistry: ModelRegistry | undefined;

  pi.on("after_provider_response", (event, ctx) => {
    if (ctx.model?.provider !== NEURALWATT_PROVIDER_ID) return;

    const headerQuotas = parseQuotaHeaders(event.headers);
    if (headerQuotas) {
      sessionCostUsd += headerQuotas.requestCostUsd;
      sessionCacheSavingsUsd += headerQuotas.cacheSavingsUsd;
    }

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
    sessionEnergyKwh = 0;
    sessionCostUsd = 0;
    sessionCacheSavingsUsd = 0;
    turnEnergyKwh = 0;
    turnEnergyHistory = [];
    summaryShown = false;
    uiCtx = ctx;
    lastEnergyStatusAt = 0;
    lastWorkingMessageAt = 0;
    ctx.ui.setStatus(ENERGY_STATUS_KEY, undefined);
    ctx.ui.setStatus(BATTERY_STATUS_KEY, undefined);
    ctx.ui.setWidget(SPARKLINE_WIDGET_KEY, undefined);
    ctx.ui.setWorkingMessage();

    if (ctx.model?.provider !== NEURALWATT_PROVIDER_ID) return;
    const apiKey = await getNeuralwattApiKey(ctx.modelRegistry);
    if (!apiKey) return;
    const quotaResult = await fetchQuotas(apiKey, configuredApiBaseUrl());
    if (quotaResult.success) emitQuotas(quotaResult.data.quotas, "api");
  });

  // OMP has no model-selection event; refresh at turn boundaries so a switch
  // away from Neuralwatt clears the visuals and a switch back restores them.
  pi.on("turn_start", (_event, ctx) => {
    uiCtx = ctx;
    turnEnergyKwh = 0;
    lastWorkingMessageAt = 0;
    summaryShown = false;
    renderEnergyStatus(true);
    // A spinner label from the previous turn would outlive its energy.
    ctx.ui.setWorkingMessage();
    renderSparkline();
    renderBattery();
  });

  pi.on("turn_end", (_event, ctx) => {
    uiCtx = ctx;
    if (turnEnergyKwh > 0) {
      turnEnergyHistory.push(turnEnergyKwh);
      if (turnEnergyHistory.length > SPARKLINE_TURNS) turnEnergyHistory.shift();
    }
    turnEnergyKwh = 0;
    lastWorkingMessageAt = 0;
    ctx.ui.setWorkingMessage();
    renderSparkline();
  });

  // `session_shutdown` runs while the host tears the TUI down, so a notice
  // raised there is usually lost; the close-confirmation path still paints.
  pi.on("session_before_shutdown", (_event, ctx) => {
    if (notifySessionSummary(ctx)) summaryShown = true;
  });

  pi.on("session_shutdown", () => {
    const ctx = uiCtx;
    if (!summaryShown) notifySessionSummary(ctx);
    ctx?.ui.setStatus(ENERGY_STATUS_KEY, undefined);
    ctx?.ui.setStatus(BATTERY_STATUS_KEY, undefined);
    ctx?.ui.setWidget(SPARKLINE_WIDGET_KEY, undefined);
    ctx?.ui.setWorkingMessage();
    uiCtx = undefined;
    sessionEnergyKwh = 0;
    sessionCostUsd = 0;
    sessionCacheSavingsUsd = 0;
    turnEnergyKwh = 0;
    turnEnergyHistory = [];
    summaryShown = false;
    currentModelRegistry = undefined;
  });
}
