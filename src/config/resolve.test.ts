import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "./defaults";
import { resolveApi, resolveApiBaseUrl, resolveSettings } from "./resolve";

describe("resolveApi", () => {
  it("defaults to openai-completions", () => {
    expect(DEFAULT_CONFIG.provider.api).toBe("openai-completions");
    expect(resolveApi(undefined)).toBe("openai-completions");
  });

  it("accepts the two known apis", () => {
    expect(resolveApi("openai-completions")).toBe("openai-completions");
    expect(resolveApi("anthropic-messages")).toBe("anthropic-messages");
  });

  it("falls back to the default for unknown values", () => {
    expect(resolveApi("responses")).toBe("openai-completions");
    expect(resolveApi("")).toBe("openai-completions");
  });
});

describe("resolveApiBaseUrl", () => {
  it("defaults when unset", () => {
    expect(resolveApiBaseUrl(undefined)).toBe(
      DEFAULT_CONFIG.provider.apiBaseUrl,
    );
    expect(resolveApiBaseUrl("")).toBe(DEFAULT_CONFIG.provider.apiBaseUrl);
    expect(resolveApiBaseUrl("   ")).toBe(DEFAULT_CONFIG.provider.apiBaseUrl);
  });

  it("trims whitespace and trailing slashes", () => {
    expect(resolveApiBaseUrl("https://gw.example/v1/")).toBe(
      "https://gw.example/v1",
    );
    expect(resolveApiBaseUrl("  https://gw.example/v1  ")).toBe(
      "https://gw.example/v1",
    );
  });

  it("accepts http and https", () => {
    expect(resolveApiBaseUrl("http://localhost:8080/v1")).toBe(
      "http://localhost:8080/v1",
    );
  });

  it("falls back for non-http and unparseable values", () => {
    expect(resolveApiBaseUrl("ftp://gw.example")).toBe(
      DEFAULT_CONFIG.provider.apiBaseUrl,
    );
    expect(resolveApiBaseUrl("not a url")).toBe(
      DEFAULT_CONFIG.provider.apiBaseUrl,
    );
  });
});

describe("resolveSettings", () => {
  it("keeps every default when the host has no stored settings", () => {
    expect(resolveSettings({})).toEqual(DEFAULT_CONFIG);
  });

  it("overlays stored values", () => {
    const resolved = resolveSettings({
      quotaCommand: false,
      quotaWarnings: false,
      freeEnergyWarnings: false,
      freeEnergyWarningPct: 35,
      energyStatus: false,
      api: "anthropic-messages",
      apiBaseUrl: "https://gw.example/v1/",
      energyWorkingMessage: false,
      energySparkline: false,
      freeEnergyBattery: false,
      quotaHistoryTab: false,
      flexNudge: false,
      flexNudgePct: 140,
      sessionSummary: false,
    });

    expect(resolved).toEqual({
      quotaCommand: { enabled: false },
      quotaWarnings: {
        enabled: false,
        freeEnergy: { enabled: false, warningPct: 35 },
      },
      energyStatus: false,
      visuals: {
        workingMessage: false,
        sparkline: false,
        freeEnergyBattery: false,
        quotaHistoryTab: false,
        flexNudge: { enabled: false, thresholdPct: 100 },
        sessionSummary: false,
      },
      provider: {
        api: "anthropic-messages",
        apiBaseUrl: "https://gw.example/v1",
      },
    });
  });

  it("ignores hand-edited values of the wrong type", () => {
    const resolved = resolveSettings({
      quotaCommand: "false",
      freeEnergyWarningPct: Number.NaN,
      api: 42,
      apiBaseUrl: null,
    });

    expect(resolved).toEqual(DEFAULT_CONFIG);
  });

  it("clamps the warning threshold to a percentage", () => {
    expect(
      resolveSettings({ freeEnergyWarningPct: 140 }).quotaWarnings.freeEnergy
        .warningPct,
    ).toBe(100);
    expect(
      resolveSettings({ freeEnergyWarningPct: -5 }).quotaWarnings.freeEnergy
        .warningPct,
    ).toBe(0);
  });
});
