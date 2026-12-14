import type { ExtensionTheme } from "@oh-my-pi/pi-coding-agent";
import { truncate } from "@oh-my-pi/pi-tui/text/width";
import { currentSettings } from "../../../src/config/settings";
import type { NeuralwattQuotas } from "../../../src/types/quota-api";
import {
  freeEnergyPeriodKwh,
  readFreeEnergyDays,
} from "../free-energy-history";
import {
  buildHistorySeries,
  type HistoryDay,
  hasTrackedDays,
  todayUtcDay,
} from "./free-energy-history-chart";
import { renderHistoryTab } from "./history-tab";
import {
  renderCreditsTab,
  renderSubscriptionTab,
  renderUsageKeyTab,
} from "./quota-tabs";

type QuotasState =
  | { type: "loading" }
  | { type: "error"; message: string }
  | { type: "loaded"; quotas: NeuralwattQuotas };

const SPINNER_INTERVAL_MS = 80;
/** Used when the theme ships no spinner frame set. */
const FALLBACK_SPINNER_FRAMES = ["\u280b", "\u2819", "\u2839", "\u2838"];

export class QuotasComponent {
  private state: QuotasState = { type: "loading" };
  private theme: ExtensionTheme;
  private requestRender: () => void;
  private onClose: () => void;
  private onRefetch: () => void;
  private spinner: NodeJS.Timeout | null = null;
  private frame = 0;
  private frames: readonly string[];
  private activeTab = 0;
  private historySeries: HistoryDay[] = [];

  constructor(
    theme: ExtensionTheme,
    requestRender: () => void,
    onClose: () => void,
    onRefetch: () => void,
  ) {
    this.theme = theme;
    this.requestRender = requestRender;
    this.onClose = onClose;
    this.onRefetch = onRefetch;
    this.frames =
      theme.symbols.spinnerFrames.length > 0
        ? theme.symbols.spinnerFrames
        : FALLBACK_SPINNER_FRAMES;
    this.startSpinner();
  }

  private startSpinner(): void {
    this.frame = 0;
    this.spinner = setInterval(() => {
      this.frame++;
      this.requestRender();
    }, SPINNER_INTERVAL_MS);
  }

  private stopSpinner(): void {
    if (this.spinner === null) return;
    clearInterval(this.spinner);
    this.spinner = null;
  }

  dispose(): void {
    this.stopSpinner();
  }

  setState(state: QuotasState): void {
    this.stopSpinner();
    if (state.type === "loading") {
      this.startSpinner();
      this.activeTab = 0;
    }
    this.state = state;
    // The command records today's usage before this state arrives, so one read
    // per load keeps the chart fresh without touching disk on every render.
    this.historySeries =
      state.type === "loaded"
        ? buildHistorySeries(readFreeEnergyDays(), todayUtcDay())
        : [];
  }

  /** Build the list of active tab labels. */
  private tabs(): string[] {
    const quotas = this.state.type === "loaded" ? this.state.quotas : undefined;
    const tabs = quotas?.subscription
      ? ["Subscription", "Credits", "Usage & Key"]
      : ["Credits", "Usage & Key"];
    if (
      currentSettings().visuals.quotaHistoryTab &&
      hasTrackedDays(this.historySeries)
    ) {
      tabs.push("History");
    }
    return tabs;
  }

  handleInput(data: string): void {
    if (data === "q" || data === "\u001b") {
      this.onClose();
      return;
    }
    if (data === "r") {
      this.onRefetch();
      return;
    }
    if (data.length === 1 && data >= "1" && data <= "9") {
      const index = Number(data) - 1;
      if (index < this.tabs().length) this.selectTab(index);
      return;
    }
    const tabCount = this.tabs().length;
    if (tabCount <= 1) return;
    if (data === "\t" || data === "tab") {
      this.selectTab((this.activeTab + 1) % tabCount);
    } else if (data === "\u001b[Z" || data === "\u001b[2Z") {
      this.selectTab((this.activeTab - 1 + tabCount) % tabCount);
    } else if (data === "\u001b[C" || data === "\u001bOC") {
      this.selectTab((this.activeTab + 1) % tabCount);
    } else if (data === "\u001b[D" || data === "\u001bOD") {
      this.selectTab((this.activeTab - 1 + tabCount) % tabCount);
    }
  }

  private selectTab(index: number): void {
    if (index === this.activeTab) return;
    this.activeTab = index;
    this.requestRender();
  }

  render(width: number): string[] {
    const lines: string[] = [];
    const contentWidth = Math.max(1, width - 4);

    lines.push(this.borderRow(width));
    lines.push(
      truncate(
        ` ${this.theme.fg("accent", this.theme.bold("Neuralwatt API Quota"))}`,
        width,
        "",
      ),
    );

    switch (this.state.type) {
      case "loading": {
        const frame = this.frames[this.frame % this.frames.length];
        lines.push(
          truncate(
            `  ${this.theme.fg("accent", frame)} ${this.theme.fg("muted", "Fetching quota...")}`,
            width,
            "",
          ),
        );
        break;
      }
      case "error":
        lines.push(
          truncate(
            this.theme.fg("error", `  ${this.state.message}`),
            width,
            "",
          ),
        );
        break;
      case "loaded":
        lines.push(
          ...this.renderLoaded(this.state.quotas, contentWidth, width),
        );
        break;
    }

    lines.push("");
    const hints = ["r refresh", "q/Esc close"];
    if (this.tabs().length > 1) hints.push("Tab/Shift+Tab switch tab");
    lines.push(this.theme.fg("dim", `  ${hints.join("  ")}`));
    lines.push(this.borderRow(width));

    return lines;
  }

  private borderRow(width: number): string {
    return truncate(
      this.theme.fg("border", "\u2500".repeat(Math.max(0, width))),
      width,
      "",
    );
  }

  private renderLoaded(
    quotas: NeuralwattQuotas,
    contentWidth: number,
    maxWidth: number,
  ): string[] {
    const lines: string[] = [];
    const tabs = this.tabs();
    const activeTab = Math.min(this.activeTab, tabs.length - 1);

    // Render tab bar with bg highlight on active tab
    lines.push("");
    const tabParts = tabs.map((label, idx) => {
      const fullLabel = ` ${label} `;
      if (idx === activeTab) {
        return this.theme.bg(
          "selectedBg",
          this.theme.fg("accent", this.theme.bold(fullLabel)),
        );
      }
      return this.theme.fg("dim", fullLabel);
    });
    lines.push(truncate(`  ${tabParts.join("  ")}`, maxWidth, ""));

    // Render content for each tab, equalize heights, show active
    const allTabContent = tabs.map((label) => {
      if (label === "Subscription") {
        return renderSubscriptionTab(
          quotas,
          contentWidth,
          maxWidth,
          this.theme,
        );
      }
      if (label === "Credits") {
        return renderCreditsTab(quotas, contentWidth, maxWidth, this.theme);
      }
      if (label === "History") {
        return renderHistoryTab(
          this.historySeries,
          quotas.daily_free_energy?.kwh_included ?? 0,
          contentWidth,
          maxWidth,
          this.theme,
        );
      }
      // "Usage & Key"
      return renderUsageKeyTab(
        quotas,
        freeEnergyPeriodKwh(quotas),
        contentWidth,
        maxWidth,
        this.theme,
      );
    });

    // Equalize tab heights so switching doesn't cause layout jumps
    const maxLen = Math.max(...allTabContent.map((t) => t.length));
    for (const tabLines of allTabContent) {
      while (tabLines.length < maxLen) tabLines.push("");
    }

    lines.push(...(allTabContent[activeTab] ?? []));

    return lines;
  }
}
