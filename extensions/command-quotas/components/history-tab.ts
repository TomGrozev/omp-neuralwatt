import type { ExtensionTheme } from "@oh-my-pi/pi-coding-agent";
import { truncate } from "@oh-my-pi/pi-tui/text/width";
import { formatKwh } from "../../../src/utils/quota-format";
import {
  colorHistoryChart,
  type HistoryDay,
  hasTrackedDays,
  historyStats,
  renderHistoryChart,
} from "./free-energy-history-chart";

const CHART_ROWS = 6;
const CHART_GUTTER = 4;

/**
 * History tab: 30-day vertical bar chart of daily free energy used, with the
 * current day highlighted, the daily allowance as a reference line, and a
 * summary of the tracked span.
 */
export function renderHistoryTab(
  series: readonly HistoryDay[],
  includedKwh: number,
  contentWidth: number,
  maxWidth: number,
  theme: ExtensionTheme,
): string[] {
  const lines: string[] = [];
  lines.push("");
  lines.push(
    truncate(
      `  ${theme.fg("accent", theme.bold("Free Energy History"))}`,
      maxWidth,
      "",
    ),
  );

  const stats = historyStats(series);
  if (!hasTrackedDays(series)) {
    lines.push(
      truncate(
        theme.fg("dim", "  No daily history recorded yet."),
        maxWidth,
        "",
      ),
    );
    return lines;
  }

  const today = series[series.length - 1]?.day ?? "";
  const chart = renderHistoryChart(series, {
    width: Math.max(1, Math.min(series.length, contentWidth - CHART_GUTTER)),
    rows: CHART_ROWS,
    includedKwh,
    today,
  });
  for (const row of colorHistoryChart(chart, theme)) {
    lines.push(truncate(`  ${row}`, maxWidth, ""));
  }

  if (includedKwh > 0) {
    lines.push(
      truncate(
        `  ${theme.fg("dim", "\u2508")} ${theme.fg("dim", `included ${formatKwh(includedKwh)}/day`)}`,
        maxWidth,
        "",
      ),
    );
  }

  const todayKwh = series[series.length - 1]?.kwh;
  lines.push(labelValue("Today", formatKwh(todayKwh ?? 0), maxWidth, theme));
  lines.push(
    labelValue("Average", formatKwh(stats.averageKwh), maxWidth, theme),
  );
  lines.push(labelValue("Total", formatKwh(stats.totalKwh), maxWidth, theme));
  lines.push(
    labelValue(
      "Days",
      `${stats.trackedDays} of ${series.length} tracked`,
      maxWidth,
      theme,
    ),
  );

  return lines;
}

/** Format a label: value pair with aligned labels. */
function labelValue(
  label: string,
  value: string,
  maxWidth: number,
  theme: ExtensionTheme,
): string {
  const labelWidth = 14;
  const padded = label.padEnd(labelWidth);
  return truncate(`  ${theme.fg("dim", padded)} ${value}`, maxWidth, "");
}
