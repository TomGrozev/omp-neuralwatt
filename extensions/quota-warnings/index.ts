import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import {
  NEURALWATT_CONFIG_UPDATED_EVENT,
  NEURALWATT_EXTENSIONS_REGISTER_EVENT,
  NEURALWATT_EXTENSIONS_REQUEST_EVENT,
  NEURALWATT_QUOTAS_UPDATED_EVENT,
  type NeuralwattConfigUpdatedPayload,
  type NeuralwattQuotasUpdatedPayload,
} from "../../src/events";
import { configLoader } from "../_shared/config";
import { checkQuotas, clearAlertState } from "./notifier";

export default async function (pi: ExtensionAPI) {
  await configLoader.load();

  let enabled = configLoader.getConfig().quotaWarnings.enabled;
  let currentProvider: string | undefined;
  let unsubscribeQuotas: (() => void) | undefined;

  // Listen for config changes at runtime
  pi.events.on(NEURALWATT_CONFIG_UPDATED_EVENT, (data: unknown) => {
    enabled = (data as NeuralwattConfigUpdatedPayload).config.quotaWarnings
      .enabled;

    if (!enabled) {
      clearAlertState();
    }
  });

  // The quota handler runs on the shared event bus, so it must only touch a
  // session ctx captured by a live session-scoped subscription: the host
  // invalidates session-bound ctx after session replacement (newSession/
  // fork/switchSession/reload). We subscribe in session_start (capturing the
  // fresh ctx in the closure) and unsubscribe in session_shutdown, before the
  // ctx can go stale.
  function handleQuotas(ctx: ExtensionContext, data: unknown): void {
    if (!enabled) return;
    if (!data || typeof data !== "object") return;
    if (currentProvider !== "neuralwatt") return;

    const { quotas } = data as NeuralwattQuotasUpdatedPayload;
    checkQuotas(ctx, quotas, configLoader.getConfig().quotaWarnings.freeEnergy);
  }

  pi.on("session_start", async (_event, ctx) => {
    unsubscribeQuotas?.();
    currentProvider = ctx.model?.provider;
    unsubscribeQuotas = pi.events.on(NEURALWATT_QUOTAS_UPDATED_EVENT, (data) =>
      handleQuotas(ctx, data),
    );

    if (currentProvider !== "neuralwatt") return;
    clearAlertState();
  });

  // omp delivers no model-selection event to extensions. Observe the live
  // session model at each turn boundary instead.
  pi.on("turn_start", (_event, ctx) => {
    const provider = ctx.model?.provider;
    if (provider !== currentProvider) currentProvider = provider;
  });

  pi.on("session_before_switch", (_event, ctx) => {
    currentProvider = ctx.model?.provider;
  });

  pi.on("session_shutdown", () => {
    unsubscribeQuotas?.();
    unsubscribeQuotas = undefined;
    currentProvider = undefined;
    clearAlertState();
  });

  pi.events.on(NEURALWATT_EXTENSIONS_REQUEST_EVENT, () => {
    pi.events.emit(NEURALWATT_EXTENSIONS_REGISTER_EVENT, {
      feature: "quotaWarnings",
    });
  });
}
