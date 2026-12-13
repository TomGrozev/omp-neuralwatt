import type { ExtensionTheme } from "@oh-my-pi/pi-coding-agent";

/** Days the history tab charts. */
export const HISTORY_SPAN_DAYS = 30;

const DAY_MS = 86_400_000;
const BLOCKS_PER_ROW = 8;
const FULL_BLOCK = "\u2588";
/** Left-aligned eighths; index 0 is an empty cell. */
const PARTIAL_BLOCKS = [
  "",
  "\u2581",
  "\u2582",
  "\u2583",
  "\u2584",
  "\u2585",
  "\u2586",
  "\u2587",
];
const REFERENCE_CHAR = "\u2508";

export interface HistoryDay {
  /** UTC date, YYYY-MM-DD. */
  day: string;
  /** kWh used that day; null when the day was never recorded. */
  kwh: number | null;
}

export type ChartCellKind = "empty" | "bar" | "today" | "over" | "reference";

export interface ChartCell {
  ch: string;
  kind: ChartCellKind;
}

export interface HistoryStats {
  trackedDays: number;
  totalKwh: number;
  averageKwh: number;
}

export interface HistoryChartOptions {
  /** Maximum columns; the oldest days are dropped when the series is longer. */
  width: number;
  rows: number;
  /** Daily allowance drawn as the reference line; 0 draws none. */
  includedKwh: number;
  /** UTC date drawn in the accent color. */
  today: string;
}

export function todayUtcDay(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** The last `span` days ending at `today`, oldest first; unrecorded days stay null. */
export function buildHistorySeries(
  days: Readonly<Record<string, number>>,
  today: string,
  span: number = HISTORY_SPAN_DAYS,
): HistoryDay[] {
  const end = Date.parse(`${today}T00:00:00Z`);
  const series: HistoryDay[] = [];
  for (let offset = span - 1; offset >= 0; offset--) {
    const day = new Date(end - offset * DAY_MS).toISOString().slice(0, 10);
    const kwh = days[day];
    series.push({
      day,
      kwh: typeof kwh === "number" && Number.isFinite(kwh) ? kwh : null,
    });
  }
  return series;
}

export function hasTrackedDays(series: readonly HistoryDay[]): boolean {
  return series.some((day) => day.kwh !== null);
}

export function historyStats(series: readonly HistoryDay[]): HistoryStats {
  let trackedDays = 0;
  let totalKwh = 0;
  for (const day of series) {
    if (day.kwh === null) continue;
    trackedDays++;
    totalKwh += day.kwh;
  }
  return {
    trackedDays,
    totalKwh,
    averageKwh: trackedDays === 0 ? 0 : totalKwh / trackedDays,
  };
}

/**
 * Vertical bars, one column per day, top row first. The scale tops out at the
 * larger of the daily allowance and the busiest day, so the reference line and
 * over-allowance days are always in frame.
 */
export function renderHistoryChart(
  series: readonly HistoryDay[],
  options: HistoryChartOptions,
): ChartCell[][] {
  const rows = Math.max(1, Math.floor(options.rows));
  const columns = Math.max(
    1,
    Math.min(series.length, Math.floor(options.width)),
  );
  const shown = series.slice(series.length - columns);
  const max = Math.max(
    options.includedKwh,
    ...shown.map((day) => day.kwh ?? 0),
    0,
  );

  const grid: ChartCell[][] = Array.from({ length: rows }, () =>
    shown.map(() => ({ ch: " ", kind: "empty" as ChartCellKind })),
  );
  if (max <= 0) return grid;

  for (const [column, day] of shown.entries()) {
    const kwh = day.kwh ?? 0;
    if (kwh <= 0) continue;
    const eighths = Math.min(
      rows * BLOCKS_PER_ROW,
      Math.max(1, Math.round((kwh / max) * rows * BLOCKS_PER_ROW)),
    );
    const kind: ChartCellKind =
      day.day === options.today
        ? "today"
        : options.includedKwh > 0 && kwh > options.includedKwh
          ? "over"
          : "bar";
    for (let row = 0; row < rows; row++) {
      const fromBottom = rows - 1 - row;
      const remaining = eighths - fromBottom * BLOCKS_PER_ROW;
      if (remaining <= 0) continue;
      grid[row][column] = {
        ch:
          remaining >= BLOCKS_PER_ROW ? FULL_BLOCK : PARTIAL_BLOCKS[remaining],
        kind,
      };
    }
  }

  const includedLevel =
    options.includedKwh > 0
      ? (options.includedKwh / max) * rows * BLOCKS_PER_ROW
      : 0;
  if (includedLevel > 0) {
    for (let row = 0; row < rows; row++) {
      const fromBottom = rows - 1 - row;
      const crossed =
        fromBottom * BLOCKS_PER_ROW < includedLevel &&
        includedLevel <= (fromBottom + 1) * BLOCKS_PER_ROW;
      if (!crossed) continue;
      for (let column = 0; column < shown.length; column++) {
        if (grid[row][column].kind !== "empty") continue;
        grid[row][column] = { ch: REFERENCE_CHAR, kind: "reference" };
      }
    }
  }

  return grid;
}

const CELL_COLORS = {
  bar: "success",
  today: "accent",
  over: "warning",
  reference: "dim",
} as const satisfies Record<Exclude<ChartCellKind, "empty">, string>;

export function colorHistoryChart(
  chart: readonly ChartCell[][],
  theme: ExtensionTheme,
): string[] {
  return chart.map((row) =>
    row
      .map((cell) =>
        cell.kind === "empty"
          ? cell.ch
          : theme.fg(CELL_COLORS[cell.kind], cell.ch),
      )
      .join(""),
  );
}
