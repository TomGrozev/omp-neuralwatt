---
"omp-neuralwatt": minor
---

Add optional energy visuals, each with its own setting: live energy in the streaming spinner (`energyWorkingMessage`, off by default), a per-turn energy sparkline above the editor (`energySparkline`), a daily free-energy battery in the footer (`freeEnergyBattery`), a 30-day History tab in `/neuralwatt:quota` (`quotaHistoryTab`), a flex suggestion with a `ctrl+alt+f` shortcut when quota runs low (`flexNudge`, `flexNudgePct`), and an energy and cost summary on exit (`sessionSummary`). The flex suggestion follows the billing order: once the day's free allowance is spent, it reports the plan quota instead of the empty block's 0%. Sub-Wh energy amounts now display correctly (0.4 Wh no longer shows as 400 Wh).
