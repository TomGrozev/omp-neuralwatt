import { describe, expect, it, vi } from "vitest";
import type { NeuralwattQuotas } from "../../src/types/quota-api";
import { decideFlexNudge, flexNudgeLines, remainingQuota } from "./nudge";

// The pure decision functions need no host plugin settings; the real loader
// drags in OMP's Bun-only module graph.
vi.mock("@oh-my-pi/pi-coding-agent/extensibility/plugins/loader", () => ({
  getPluginSettings: async () => ({}),
}));

const NOW = Date.parse("2026-11-14T12:00:00Z");
const STANDARD_MODEL = { provider: "neuralwatt", id: "glm-5.3" };

function quotas(overrides: Partial<NeuralwattQuotas> = {}): NeuralwattQuotas {
  return {
    snapshot_at: "2026-11-14T11:59:00Z",
    balance: {
      credits_remaining_usd: 35.68,
      total_credits_usd: 35.68,
      credits_used_usd: 0,
      accounting_method: "energy",
    },
    usage: {
      lifetime: { cost_usd: 0, requests: 0, tokens: 0, energy_kwh: 0 },
      current_month: { cost_usd: 0, requests: 0, tokens: 0, energy_kwh: 0 },
    },
    limits: { overage_limit_usd: null, rate_limit_tier: "standard" },
    subscription: null,
    key: { name: "test", allowance: null },
    ...overrides,
  };
}

function freeEnergy(
  overrides: Partial<NonNullable<NeuralwattQuotas["daily_free_energy"]>> = {},
): NonNullable<NeuralwattQuotas["daily_free_energy"]> {
  return {
    kwh_included: 0.825,
    kwh_used: 0.7425,
    kwh_remaining: 0.0825,
    reset_at: "2026-11-15T00:00:00Z",
    model_labels: ["GLM-5.3-Flash"],
    ...overrides,
  };
}

function subscription(
  overrides: Partial<NonNullable<NeuralwattQuotas["subscription"]>> = {},
): NonNullable<NeuralwattQuotas["subscription"]> {
  return {
    plan: "standard",
    status: "active",
    billing_interval: "month",
    current_period_start: "2026-11-01T00:00:00Z",
    current_period_end: "2026-12-01T00:00:00Z",
    auto_renew: true,
    kwh_included: 16,
    kwh_used: 14,
    kwh_remaining: 2,
    in_overage: false,
    ...overrides,
  };
}

describe("remainingQuota", () => {
  it("prefers the fresh daily free-energy block", () => {
    expect(
      remainingQuota(
        quotas({
          daily_free_energy: freeEnergy(),
          subscription: subscription(),
        }),
        NOW,
      ),
    ).toEqual({ pct: 10, pool: "free-energy" });
  });

  it("falls back to subscription energy once the block is stale", () => {
    expect(
      remainingQuota(
        quotas({
          daily_free_energy: freeEnergy({ reset_at: "2026-11-14T00:00:00Z" }),
          subscription: subscription(),
        }),
        NOW,
      ),
    ).toEqual({ pct: 13, pool: "energy" });
  });

  it("falls back to subscription energy once the day's allowance is spent", () => {
    expect(
      remainingQuota(
        quotas({
          daily_free_energy: freeEnergy({ kwh_used: 0.825, kwh_remaining: 0 }),
          subscription: subscription({
            kwh_included: 11.6431,
            kwh_used: 8.5129,
            kwh_remaining: 3.1303,
          }),
        }),
        NOW,
      ),
    ).toEqual({ pct: 27, pool: "energy" });
  });

  it("ignores a free-energy block that includes nothing", () => {
    expect(
      remainingQuota(
        quotas({
          daily_free_energy: freeEnergy({
            kwh_included: 0,
            kwh_used: 0,
            kwh_remaining: 0,
          }),
          subscription: subscription(),
        }),
        NOW,
      ),
    ).toEqual({ pct: 13, pool: "energy" });
  });

  it("uses balance credits without a subscription", () => {
    expect(remainingQuota(quotas(), NOW)).toEqual({
      pct: 100,
      pool: "credits",
    });
  });

  it("reports nothing when no pool has a configured amount", () => {
    expect(
      remainingQuota(
        quotas({
          balance: {
            credits_remaining_usd: 0,
            total_credits_usd: 0,
            credits_used_usd: 0,
            accounting_method: "energy",
          },
        }),
        NOW,
      ),
    ).toBeUndefined();
  });

  it("skips a subscription with no included quota", () => {
    expect(
      remainingQuota(
        quotas({ subscription: subscription({ kwh_included: 0 }) }),
        NOW,
      ),
    ).toEqual({ pct: 100, pool: "credits" });
  });
});

describe("decideFlexNudge", () => {
  const base = {
    quotas: quotas({ subscription: subscription() }),
    model: STANDARD_MODEL,
    hasFlexVariant: true,
    thresholdPct: 20,
    now: NOW,
  };

  it("shows at the threshold with the remaining percentage", () => {
    expect(decideFlexNudge({ ...base, thresholdPct: 13 })).toEqual({
      show: true,
      pct: 13,
      pool: "energy",
    });
  });

  it("hides one percentage point above the threshold", () => {
    expect(decideFlexNudge({ ...base, thresholdPct: 12 })).toEqual({
      show: false,
    });
  });

  it("shows at 0% with a zero threshold", () => {
    expect(
      decideFlexNudge({
        ...base,
        thresholdPct: 0,
        quotas: quotas({
          balance: {
            credits_remaining_usd: 0,
            total_credits_usd: 10,
            credits_used_usd: 10,
            accounting_method: "energy",
          },
        }),
      }),
    ).toEqual({ show: true, pct: 0, pool: "credits" });
  });

  it("never hides real data behind a 100% threshold", () => {
    expect(decideFlexNudge({ ...base, thresholdPct: 100 }).show).toBe(true);
  });

  it("hides without quota data", () => {
    expect(decideFlexNudge({ ...base, quotas: undefined })).toEqual({
      show: false,
    });
  });

  it("hides for a flex model", () => {
    expect(
      decideFlexNudge({
        ...base,
        model: { ...STANDARD_MODEL, id: "glm-5.3-flex" },
      }),
    ).toEqual({ show: false });
  });

  it("hides for a non-neuralwatt model", () => {
    expect(
      decideFlexNudge({
        ...base,
        model: { provider: "anthropic", id: "claude-sonnet-5" },
      }),
    ).toEqual({ show: false });
  });

  it("hides when the registry has no flex variant", () => {
    expect(decideFlexNudge({ ...base, hasFlexVariant: false })).toEqual({
      show: false,
    });
  });

  it("hides with no model", () => {
    expect(decideFlexNudge({ ...base, model: undefined })).toEqual({
      show: false,
    });
  });
});

describe("flexNudgeLines", () => {
  it("names the percentage, the flex model and the shortcut", () => {
    const [line] = flexNudgeLines({
      pct: 12,
      flexModelName: "GLM-5.3-Flex",
      shortcut: "ctrl+alt+f",
    });
    expect(line).toContain("12% left");
    expect(line).toContain("GLM-5.3-Flex");
    expect(line).toContain("ctrl+alt+f");
  });
});
