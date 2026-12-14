import { describe, expect, it } from "vitest";
import { formatKwh } from "../../src/utils/quota-format";
import {
  formatFreeEnergyBattery,
  formatResetCountdown,
  formatSessionSummary,
  formatSparkline,
  formatWorkingMessage,
  sparklineBlocks,
} from "./visuals";

const NOW = Date.parse("2026-11-15T00:00:00Z");
const FUTURE = "2026-11-15T04:12:00Z";

describe("formatKwh", () => {
  it("shows sub-Wh values in Wh, not scaled by a million", () => {
    expect(formatKwh(0.0004)).toBe("0.4 Wh");
    expect(formatKwh(0.004)).toBe("4.0 Wh");
    expect(formatKwh(1.5)).toBe("1.50 kWh");
  });
});

describe("formatWorkingMessage", () => {
  it("carries the energy and the working marker", () => {
    expect(formatWorkingMessage(0.004)).toBe("\u26A1 4.0 Wh · working…");
  });
});

describe("sparklineBlocks", () => {
  it("is empty for no turns", () => {
    expect(sparklineBlocks([])).toBe("");
  });

  it("renders all-equal values at full height", () => {
    expect(sparklineBlocks([0.004, 0.004, 0.004])).toBe("███");
  });

  it("renders all-zero values at the lowest block", () => {
    expect(sparklineBlocks([0, 0])).toBe("▁▁");
  });

  it("scales intermediate values against the largest turn", () => {
    expect(sparklineBlocks([0.001, 0.002, 0.003, 0.0005])).toBe("▃▆█▂");
  });
});

describe("formatSparkline", () => {
  it("shows the blocks and the session total", () => {
    expect(formatSparkline([0.001, 0.002], 0.003)).toBe("\u26A1 ▅█ 3.0 Wh");
  });
});

describe("formatResetCountdown", () => {
  it("is undefined for a past or unreadable reset", () => {
    expect(formatResetCountdown("2026-11-14T23:00:00Z", NOW)).toBeUndefined();
    expect(formatResetCountdown("not-a-date", NOW)).toBeUndefined();
  });

  it("counts hours and minutes", () => {
    expect(formatResetCountdown(FUTURE, NOW)).toBe("4h12m");
  });

  it("drops a zero minute part", () => {
    expect(formatResetCountdown("2026-11-15T01:00:00Z", NOW)).toBe("1h");
  });

  it("counts days for long resets", () => {
    expect(formatResetCountdown("2026-11-17T03:00:00Z", NOW)).toBe("2d3h");
  });

  it("rounds sub-minute resets down", () => {
    expect(formatResetCountdown("2026-11-15T00:00:30Z", NOW)).toBe("<1m");
  });
});

describe("formatFreeEnergyBattery", () => {
  it("hides a stale allowance", () => {
    expect(
      formatFreeEnergyBattery(
        {
          kwh_included: 0.825,
          kwh_remaining: 0.5,
          reset_at: "2026-11-14T23:59:59Z",
        },
        NOW,
        20,
      ),
    ).toBeUndefined();
  });

  it("hides an unreadable reset", () => {
    expect(
      formatFreeEnergyBattery(
        { kwh_included: 1, kwh_remaining: 1, reset_at: "" },
        NOW,
        20,
      ),
    ).toBeUndefined();
  });

  it("shows a full battery without severity at 100%", () => {
    expect(
      formatFreeEnergyBattery(
        { kwh_included: 0.825, kwh_remaining: 0.825, reset_at: FUTURE },
        NOW,
        20,
      ),
    ).toEqual({ text: "\u{1F50B} ▰▰▰▰▰ 100% · resets 4h12m" });
  });

  it("shows an empty battery at 0%", () => {
    expect(
      formatFreeEnergyBattery(
        { kwh_included: 0.825, kwh_remaining: 0, reset_at: FUTURE },
        NOW,
        20,
      ),
    ).toEqual({ text: "\u{1F50B} ▱▱▱▱▱ 0% · resets 4h12m", severity: "error" });
  });

  it("warns at the threshold and errors at half of it", () => {
    expect(
      formatFreeEnergyBattery(
        { kwh_included: 1, kwh_remaining: 0.2, reset_at: FUTURE },
        NOW,
        20,
      )?.severity,
    ).toBe("warning");
    expect(
      formatFreeEnergyBattery(
        { kwh_included: 1, kwh_remaining: 0.1, reset_at: FUTURE },
        NOW,
        20,
      )?.severity,
    ).toBe("error");
    expect(
      formatFreeEnergyBattery(
        { kwh_included: 1, kwh_remaining: 0.21, reset_at: FUTURE },
        NOW,
        20,
      )?.severity,
    ).toBeUndefined();
  });

  it("clamps remaining energy above the included amount", () => {
    expect(
      formatFreeEnergyBattery(
        { kwh_included: 1, kwh_remaining: 2, reset_at: FUTURE },
        NOW,
        20,
      )?.text,
    ).toBe("\u{1F50B} ▰▰▰▰▰ 100% · resets 4h12m");
  });
});

describe("formatSessionSummary", () => {
  it("omits parts with no data", () => {
    expect(
      formatSessionSummary({
        energyKwh: 0.012,
        costUsd: 0,
        cacheSavingsUsd: 0,
      }),
    ).toBe("Neuralwatt session: 12.0 Wh");
  });

  it("joins energy, cost and cache savings", () => {
    expect(
      formatSessionSummary({
        energyKwh: 0.012,
        costUsd: 0.014,
        cacheSavingsUsd: 0.004,
      }),
    ).toBe("Neuralwatt session: 12.0 Wh, $0.01, cache saved <$0.01");
  });

  it("is undefined without any data", () => {
    expect(
      formatSessionSummary({ energyKwh: 0, costUsd: 0, cacheSavingsUsd: 0 }),
    ).toBeUndefined();
  });
});
