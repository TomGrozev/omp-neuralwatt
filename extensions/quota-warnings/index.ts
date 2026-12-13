import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { currentSettings, loadSettings } from "../../src/config/settings";
import {
  NEURALWATT_QUOTAS_UPDATED_EVENT,
  type NeuralwattQuotasUpdatedPayload,
} from "../../src/events";
import { checkQuotas, clearAlertState } from "./notifier";

export default async function (pi: ExtensionAPI) {
  await loadSettings();

  let currentProvider: string | undefined;
  let unsubscribeQuotas: (() => void) | undefined;

  // The quota handler runs on the shared event bus, so it must only touch a
  // session ctx captured by a live session-scoped subscription: the host
  // invalidates session-bound ctx after session replacement (newSession/
  // fork/switchSession/reload). We subscribe in session_start (capturing the
  // fresh ctx in the closure) and unsubscribe in session_shutdown, before the
  // ctx can go stale.
  function handleQuotas(ctx: ExtensionContext, data: unknown): void {
    const settings = currentSettings().quotaWarnings;
    if (!settings.enabled) return;
    if (!data || typeof data !== "object") return;
    if (currentProvider !== "neuralwatt") return;

    const { quotas } = data as NeuralwattQuotasUpdatedPayload;
    checkQuotas(ctx, quotas, settings.freeEnergy);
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
}
