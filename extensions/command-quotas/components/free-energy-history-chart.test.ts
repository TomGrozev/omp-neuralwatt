import { describe, expect, it } from "vitest";
import {
  buildHistorySeries,
  type ChartCell,
  hasTrackedDays,
  historyStats,
  renderHistoryChart,
  todayUtcDay,
} from "./free-energy-history-chart";

const TODAY = "2026-03-10";

function chartLines(chart: readonly ChartCell[][]): string[] {
  return chart.map((row) => row.map((cell) => cell.ch).join(""));
}

describe("buildHistorySeries", () => {
  it("fills a window ending today, oldest first", () => {
    const series = buildHistorySeries({ [TODAY]: 1.5 }, TODAY, 3);
    expect(series.map((day) => day.day)).toEqual([
      "2026-03-08",
      "2026-03-09",
      "2026-03-10",
    ]);
  });

  it("keeps unrecorded days as gaps", () => {
    const series = buildHistorySeries({ [TODAY]: 1.5 }, TODAY, 2);
    expect(series.map((day) => day.kwh)).toEqual([null, 1.5]);
  });

  it("ignores values that are not finite numbers", () => {
    const series = buildHistorySeries(
      { [TODAY]: Number.NaN } as Record<string, number>,
      TODAY,
      1,
    );
    expect(series[0]?.kwh).toBeNull();
  });
});

describe("historyStats", () => {
  it("counts only tracked days in the average", () => {
    const series = buildHistorySeries(
      { "2026-03-09": 2, [TODAY]: 4 },
      TODAY,
      2,
    );
    expect(historyStats(series)).toEqual({
      trackedDays: 2,
      totalKwh: 6,
      averageKwh: 3,
    });
  });

  it("reports zeros for an empty window", () => {
    const series = buildHistorySeries({}, TODAY, 2);
    expect(hasTrackedDays(series)).toBe(false);
    expect(historyStats(series)).toEqual({
      trackedDays: 0,
      totalKwh: 0,
      averageKwh: 0,
    });
  });
});

describe("renderHistoryChart", () => {
  it("renders one column per day, width-limited to the newest days", () => {
    const series = buildHistorySeries(
      { "2026-03-09": 1, [TODAY]: 1 },
      TODAY,
      4,
    );
    const chart = renderHistoryChart(series, {
      width: 2,
      rows: 2,
      includedKwh: 1,
      today: TODAY,
    });
    expect(chartLines(chart)).toEqual(["\u2588\u2588", "\u2588\u2588"]);
  });

  it("leaves missing days blank", () => {
    const series = buildHistorySeries({ [TODAY]: 1 }, TODAY, 3);
    const chart = renderHistoryChart(series, {
      width: 3,
      rows: 2,
      includedKwh: 0,
      today: TODAY,
    });
    expect(chartLines(chart)).toEqual(["  \u2588", "  \u2588"]);
  });

  it("highlights today and marks days over the allowance", () => {
    const series = buildHistorySeries(
      { "2026-03-09": 3, [TODAY]: 1 },
      TODAY,
      2,
    );
    const chart = renderHistoryChart(series, {
      width: 2,
      rows: 2,
      includedKwh: 1,
      today: TODAY,
    });
    expect(chart[0]?.[0]?.kind).toBe("over");
    expect(chart[1]?.[1]?.kind).toBe("today");
  });

  it("draws the allowance as a reference line in empty cells", () => {
    const series = buildHistorySeries({ [TODAY]: 1 }, TODAY, 2);
    const chart = renderHistoryChart(series, {
      width: 2,
      rows: 2,
      includedKwh: 1,
      today: TODAY,
    });
    expect(chart[0]?.[0]).toEqual({ ch: "\u2508", kind: "reference" });
  });

  it("renders a blank grid when nothing was used", () => {
    const series = buildHistorySeries({ [TODAY]: 0 }, TODAY, 2);
    const chart = renderHistoryChart(series, {
      width: 2,
      rows: 3,
      includedKwh: 0,
      today: TODAY,
    });
    expect(chartLines(chart)).toEqual(["  ", "  ", "  "]);
  });

  it("scales to the busiest day when it exceeds the allowance", () => {
    const series = buildHistorySeries({ "2026-03-09": 4 }, TODAY, 2);
    const chart = renderHistoryChart(series, {
      width: 2,
      rows: 4,
      includedKwh: 2,
      today: TODAY,
    });
    // The busiest day fills the grid, so the allowance line sits mid-chart.
    expect(chartLines(chart)).toEqual([
      "\u2588 ",
      "\u2588 ",
      "\u2588\u2508",
      "\u2588 ",
    ]);
  });
});

describe("todayUtcDay", () => {
  it("formats the UTC date", () => {
    expect(todayUtcDay(Date.parse("2026-03-10T23:30:00Z"))).toBe("2026-03-10");
  });
});
