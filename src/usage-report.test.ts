import type { UsageReport } from "@oh-my-pi/pi-ai";
import { describe, expect, it } from "vitest";
import type { NeuralwattQuotas } from "./types/quota-api";
import { buildNeuralwattUsageReport } from "./usage-report";

const NOW = Date.parse("2026-12-13T12:00:00Z");

function quotas(overrides: Partial<NeuralwattQuotas> = {}): NeuralwattQuotas {
  return {
    snapshot_at: "2026-12-13T11:59:00Z",
    balance: {
      credits_remaining_usd: 12.5,
      total_credits_usd: 20,
      credits_used_usd: 7.5,
      accounting_method: "energy",
    },
    usage: {
      lifetime: { cost_usd: 0, requests: 0, tokens: 0, energy_kwh: 0 },
      current_month: { cost_usd: 0, requests: 0, tokens: 0, energy_kwh: 0 },
    },
    limits: { overage_limit_usd: null, rate_limit_tier: "standard" },
    subscription: {
      plan: "standard",
      status: "active",
      billing_interval: "month",
      current_period_start: "2026-12-01T00:00:00Z",
      current_period_end: "2027-01-01T00:00:00Z",
      auto_renew: true,
      kwh_included: 10,
      kwh_used: 8,
      kwh_remaining: 2,
      in_overage: false,
    },
    daily_free_energy: {
      kwh_included: 5,
      kwh_used: 1.25,
      kwh_remaining: 3.75,
      reset_at: "2026-12-14T00:00:00Z",
      model_labels: ["Standard"],
    },
    key: { name: "test", allowance: null },
    ...overrides,
  };
}

function limit(report: UsageReport, id: string) {
  return report.limits.find((entry) => entry.id === id);
}

describe("buildNeuralwattUsageReport", () => {
  it("reports subscription and daily energy in kWh", () => {
    const report = buildNeuralwattUsageReport(quotas(), NOW);

    const energy = limit(report, "neuralwatt:energy:subscription");
    expect(energy?.amount).toEqual({
      used: 8,
      limit: 10,
      remaining: 2,
      usedFraction: 0.8,
      unit: "unknown",
    });
    expect(energy?.status).toBe("warning");
    expect(energy?.label).toContain("kWh");
    expect(energy?.window?.resetsAt).toBe(Date.parse("2027-01-01T00:00:00Z"));

    const free = limit(report, "neuralwatt:energy:daily-free");
    expect(free?.amount.usedFraction).toBe(0.25);
    expect(free?.window?.durationMs).toBe(86_400_000);
  });

  it("drops a stale daily free-energy block", () => {
    const stale = quotas({
      daily_free_energy: {
        kwh_included: 5,
        kwh_used: 5,
        kwh_remaining: 0,
        reset_at: "2026-12-13T11:00:00Z",
        model_labels: [],
      },
    });

    expect(
      limit(
        buildNeuralwattUsageReport(stale, NOW),
        "neuralwatt:energy:daily-free",
      ),
    ).toBeUndefined();
  });

  it("reports credits and the plan", () => {
    const report = buildNeuralwattUsageReport(quotas(), NOW);

    expect(limit(report, "neuralwatt:credits")?.amount).toEqual({
      remaining: 12.5,
      unit: "usd",
    });
    expect(report.metadata?.subscriptionPlan).toBe("standard");
  });

  it("marks an exhausted pool", () => {
    const base = quotas();
    const report = buildNeuralwattUsageReport(
      quotas({
        subscription: base.subscription
          ? { ...base.subscription, kwh_used: 10, kwh_remaining: 0 }
          : null,
      }),
      NOW,
    );

    expect(limit(report, "neuralwatt:energy:subscription")?.status).toBe(
      "exhausted",
    );
  });
});
