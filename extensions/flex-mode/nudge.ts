import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { currentSettings } from "../../src/config/settings";
import { NEURALWATT_PROVIDER_ID } from "../../src/constants";
import {
  NEURALWATT_QUOTAS_UPDATED_EVENT,
  type NeuralwattQuotasUpdatedPayload,
} from "../../src/events";
import type { NeuralwattQuotas } from "../../src/types/quota-api";
import {
  isFreeEnergyStale,
  percentCreditsRemaining,
  percentEnergyRemaining,
  percentFreeEnergyRemaining,
} from "../../src/utils/quota-bar";
import {
  flexVariantId,
  isFlexModelId,
  notifyFlexModeResult,
  toggleFlexMode,
} from "./flex-mode";

export const FLEX_NUDGE_WIDGET_KEY = "neuralwatt-flex-nudge";

/** Free in omp's default keymap; remaps are the user's to reconcile. */
export const FLEX_NUDGE_SHORTCUT = "ctrl+alt+f";

/** Flex bills 0.65x the kWh of a standard call, so the same work is ~35% cheaper. */
const FLEX_SAVINGS_PCT = 35;

export type FlexNudgePool = "free-energy" | "energy" | "credits";

interface FlexNudgeModel {
  provider: string;
  id: string;
}

export interface FlexNudgeInput {
  quotas: NeuralwattQuotas | undefined;
  model: FlexNudgeModel | undefined;
  /** The registry holds a non-identical `-flex` counterpart of `model`. */
  hasFlexVariant: boolean;
  thresholdPct: number;
  now?: number;
}

export type FlexNudgeDecision =
  | { show: false }
  | { show: true; pct: number; pool: FlexNudgePool };

/**
 * The pool the user is actually spending, following the warning stages: the
 * daily free-energy allowance while the promo block is fresh, else
 * subscription energy, else balance credits. A pool with no configured amount
 * (header snapshots report `total_credits_usd: 0`) says nothing about spend.
 */
export function remainingQuota(
  quotas: NeuralwattQuotas,
  now: number = Date.now(),
): { pct: number; pool: FlexNudgePool } | undefined {
  const free = quotas.daily_free_energy;
  // The day's allowance is the pool only while it still has something to spend;
  // once it runs out, covered models bill the plan quota, so reporting the empty
  // block's 0% would hide a healthy plan pool.
  if (
    free &&
    free.kwh_included > 0 &&
    free.kwh_remaining > 0 &&
    !isFreeEnergyStale(free, now)
  ) {
    return { pct: percentFreeEnergyRemaining(free), pool: "free-energy" };
  }

  const sub = quotas.subscription;
  if (sub && sub.kwh_included > 0) {
    return { pct: percentEnergyRemaining(sub), pool: "energy" };
  }

  if (quotas.balance.total_credits_usd > 0) {
    return { pct: percentCreditsRemaining(quotas), pool: "credits" };
  }

  return undefined;
}

export function decideFlexNudge(input: FlexNudgeInput): FlexNudgeDecision {
  const { model, hasFlexVariant, quotas, thresholdPct } = input;
  if (!model || model.provider !== NEURALWATT_PROVIDER_ID) {
    return { show: false };
  }
  // A flex model's "variant" lookup resolves back to its standard sibling, so
  // exclude the flex side explicitly instead of trusting the lookup alone.
  if (isFlexModelId(model.id) || !hasFlexVariant) return { show: false };
  if (!quotas) return { show: false };

  const remaining = remainingQuota(quotas, input.now);
  if (!remaining || remaining.pct > thresholdPct) return { show: false };
  return { show: true, pct: remaining.pct, pool: remaining.pool };
}

export interface FlexNudgeLineInput {
  pct: number;
  flexModelName: string;
  shortcut: string;
}

export function flexNudgeLines(input: FlexNudgeLineInput): readonly string[] {
  return [
    `Low on energy (${input.pct}% left) · switch to ${input.flexModelName}, ~${FLEX_SAVINGS_PCT}% cheaper · ${input.shortcut}`,
  ];
}

export function registerFlexNudge(pi: ExtensionAPI): void {
  let quotas: NeuralwattQuotas | undefined;
  /** The shortcut already switched this session: stop nagging until the next one. */
  let dismissed = false;
  /** One widget line, so identical refresh passes don't repaint it. */
  let shown: string | undefined;
  let unsubscribe: (() => void) | undefined;

  function applyWidget(
    ctx: ExtensionContext,
    lines: readonly string[] | undefined,
  ): void {
    const text = lines?.join("\n");
    if (text === shown) return;
    shown = text;
    ctx.ui.setWidget(FLEX_NUDGE_WIDGET_KEY, lines);
  }

  function refresh(ctx: ExtensionContext): void {
    const settings = currentSettings().visuals.flexNudge;
    const model = ctx.model;
    if (
      !ctx.hasUI ||
      !settings.enabled ||
      dismissed ||
      model?.provider !== NEURALWATT_PROVIDER_ID
    ) {
      applyWidget(ctx, undefined);
      return;
    }

    const target = ctx.modelRegistry.find(
      model.provider,
      flexVariantId(model.id),
    );
    const decision = decideFlexNudge({
      quotas,
      model,
      hasFlexVariant: target !== undefined && target.id !== model.id,
      thresholdPct: settings.thresholdPct,
    });
    if (!decision.show) {
      applyWidget(ctx, undefined);
      return;
    }

    applyWidget(
      ctx,
      flexNudgeLines({
        pct: decision.pct,
        flexModelName: target?.name ?? model.id,
        shortcut: FLEX_NUDGE_SHORTCUT,
      }),
    );
  }

  pi.registerShortcut(FLEX_NUDGE_SHORTCUT, {
    description:
      "Switch the current Neuralwatt model to its cheaper -flex variant",
    handler: async (ctx) => {
      const result = await toggleFlexMode(pi, ctx);
      notifyFlexModeResult(ctx, result);
      if (result.status === "toggled" && result.enabled) dismissed = true;
      refresh(ctx);
    },
  });

  // The quota payload arrives on the shared bus, so it may only touch a ctx
  // captured by a session-scoped subscription: the host invalidates
  // session-bound ctx after session replacement.
  pi.on("session_start", (_event, ctx) => {
    unsubscribe?.();
    quotas = undefined;
    dismissed = false;
    shown = undefined;
    unsubscribe = pi.events.on(NEURALWATT_QUOTAS_UPDATED_EVENT, (data) => {
      if (!data || typeof data !== "object") return;
      quotas = (data as NeuralwattQuotasUpdatedPayload).quotas;
      refresh(ctx);
    });
    refresh(ctx);
  });

  // omp has no model-selection event; re-evaluate at each turn boundary so a
  // switch to a flex model or away from Neuralwatt hides the widget.
  pi.on("turn_start", (_event, ctx) => {
    refresh(ctx);
  });

  pi.on("session_shutdown", (_event, ctx) => {
    unsubscribe?.();
    unsubscribe = undefined;
    quotas = undefined;
    dismissed = false;
    shown = undefined;
    ctx.ui.setWidget(FLEX_NUDGE_WIDGET_KEY, undefined);
  });
}
