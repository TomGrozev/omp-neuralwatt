import type { NeuralwattDailyFreeEnergy } from "../../src/types/quota-api";
import {
  isFreeEnergyStale,
  percentFreeEnergyRemaining,
} from "../../src/utils/quota-bar";
import { formatKwh, formatUsd } from "../../src/utils/quota-format";

/** Fraction blocks, lowest first. */
const SPARKLINE_BLOCKS = "▁▂▃▄▅▆▇█";
const BATTERY_CELLS = 5;
const BATTERY_FULL = "▰";
const BATTERY_EMPTY = "▱";
// The repo lint bans literal emoji in code, so the icons use escapes.
const ENERGY_ICON = "\u26A1";
const BATTERY_ICON = "\u{1F50B}";

export interface SessionTotals {
  energyKwh: number;
  costUsd: number;
  cacheSavingsUsd: number;
}

export interface FreeEnergyBattery {
  text: string;
  /** Absent above the warning threshold: the footer keeps the text plain. */
  severity?: "warning" | "error";
}

export function formatWorkingMessage(kwh: number): string {
  return `${ENERGY_ICON} ${formatKwh(kwh)} · working…`;
}

/** One block per turn energy, scaled to the largest value in the window. */
export function sparklineBlocks(values: readonly number[]): string {
  if (values.length === 0) return "";
  const max = Math.max(...values);
  const top = SPARKLINE_BLOCKS.length - 1;
  return values
    .map((value) => {
      const index =
        max > 0
          ? Math.min(top, Math.max(0, Math.round((value / max) * top)))
          : 0;
      return SPARKLINE_BLOCKS[index];
    })
    .join("");
}

export function formatSparkline(
  turns: readonly number[],
  sessionTotalKwh: number,
): string {
  return `${ENERGY_ICON} ${sparklineBlocks(turns)} ${formatKwh(sessionTotalKwh)}`;
}

/** Compact time until `resetAt`, or undefined when unparseable or already past. */
export function formatResetCountdown(
  resetAt: string,
  now: number,
): string | undefined {
  const reset = Date.parse(resetAt);
  if (!Number.isFinite(reset)) return undefined;
  const ms = reset - now;
  if (ms <= 0) return undefined;

  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor((minutes % 1_440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days}d${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h${mins}m` : `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return "<1m";
}

/**
 * Footer battery for the daily free-energy allowance. A snapshot whose reset
 * instant has passed (or cannot be read) is stale and hides the battery.
 */
export function formatFreeEnergyBattery(
  block: Pick<
    NeuralwattDailyFreeEnergy,
    "kwh_included" | "kwh_remaining" | "reset_at"
  >,
  now: number,
  warningPct: number,
): FreeEnergyBattery | undefined {
  if (!Number.isFinite(Date.parse(block.reset_at))) return undefined;
  if (isFreeEnergyStale(block, now)) return undefined;

  const pct = Math.min(100, Math.max(0, percentFreeEnergyRemaining(block)));
  const filled = Math.min(
    BATTERY_CELLS,
    Math.max(0, Math.round((pct / 100) * BATTERY_CELLS)),
  );
  const cells =
    BATTERY_FULL.repeat(filled) + BATTERY_EMPTY.repeat(BATTERY_CELLS - filled);
  const countdown = formatResetCountdown(block.reset_at, now);
  const reset = countdown ? ` · resets ${countdown}` : "";
  const severity =
    pct <= warningPct / 2 ? "error" : pct <= warningPct ? "warning" : undefined;
  return { text: `${BATTERY_ICON} ${cells} ${pct}%${reset}`, severity };
}

/** Session-end summary; absent parts stay out, and no data at all yields undefined. */
export function formatSessionSummary(
  totals: SessionTotals,
): string | undefined {
  const parts: string[] = [];
  if (totals.energyKwh > 0) parts.push(formatKwh(totals.energyKwh));
  if (totals.costUsd > 0) parts.push(formatUsd(totals.costUsd));
  if (totals.cacheSavingsUsd > 0)
    parts.push(`cache saved ${formatUsd(totals.cacheSavingsUsd)}`);
  if (parts.length === 0) return undefined;
  return `Neuralwatt session: ${parts.join(", ")}`;
}
