import type { UsageLimit, UsageReport, UsageStatus } from "@oh-my-pi/pi-ai";
import type { NeuralwattQuotas } from "./types/quota-api";

/** Used fraction at which OMP paints a quota warning. */
const WARNING_FRACTION = 0.8;
const DAY_MS = 86_400_000;

function statusFor(usedFraction: number | undefined): UsageStatus | undefined {
  if (usedFraction === undefined) return undefined;
  if (usedFraction >= 1) return "exhausted";
  return usedFraction >= WARNING_FRACTION ? "warning" : "ok";
}

function parsedAt(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const at = Date.parse(value);
  return Number.isFinite(at) ? at : undefined;
}

/**
 * kWh has no `UsageUnit`, so energy limits report `unknown` and carry the unit
 * in their label. OMP prints absolute amounts for such limits and skips a
 * suffix; the percentage bar still comes from `usedFraction`.
 */
function energyLimit(
  id: string,
  label: string,
  used: number,
  limit: number,
  remaining: number,
  window: UsageLimit["window"],
): UsageLimit {
  const usedFraction = limit > 0 ? used / limit : undefined;
  return {
    id,
    label,
    scope: { provider: "neuralwatt", windowId: window?.id },
    window,
    amount: {
      used,
      limit,
      remaining,
      usedFraction,
      unit: "unknown",
    },
    status: statusFor(usedFraction),
  };
}

/**
 * Normalize `/v1/quota` into OMP's usage report so `/usage`, `omp usage`, the
 * `usage` status-line segment, and credential health read energy figures
 * instead of an equivalent dollar estimate.
 */
export function buildNeuralwattUsageReport(
  quotas: NeuralwattQuotas,
  now: number = Date.now(),
): UsageReport {
  const limits: UsageLimit[] = [];
  const sub = quotas.subscription;

  if (sub && sub.kwh_included > 0) {
    limits.push(
      energyLimit(
        "neuralwatt:energy:subscription",
        `Subscription energy (kWh${sub.plan ? `, ${sub.plan}` : ""})`,
        sub.kwh_used,
        sub.kwh_included,
        sub.kwh_remaining,
        {
          id: "monthly",
          label: "Billing period",
          resetsAt: parsedAt(sub.current_period_end),
        },
      ),
    );
  }

  const free = quotas.daily_free_energy;
  const freeResetsAt = parsedAt(free?.reset_at);
  if (free && free.kwh_included > 0 && (freeResetsAt ?? 0) > now) {
    limits.push(
      energyLimit(
        "neuralwatt:energy:daily-free",
        "Daily free energy (kWh)",
        free.kwh_used,
        free.kwh_included,
        free.kwh_remaining,
        {
          id: "daily",
          label: "Daily allowance",
          durationMs: DAY_MS,
          resetsAt: freeResetsAt,
        },
      ),
    );
  }

  limits.push({
    id: "neuralwatt:credits",
    label: "Credits",
    scope: { provider: "neuralwatt" },
    amount: {
      remaining: quotas.balance.credits_remaining_usd,
      unit: "usd",
    },
  });

  return {
    provider: "neuralwatt",
    fetchedAt: now,
    limits,
    notes: ["Energy limits are in kWh."],
    metadata: sub?.plan ? { subscriptionPlan: sub.plan } : undefined,
  };
}
