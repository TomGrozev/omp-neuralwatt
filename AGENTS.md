# omp-neuralwatt

OMP-only extension suite providing a Neuralwatt inference API provider. Support for the Pi coding agent was dropped, including the legacy `pi`/`omp` host split, the old TUI and settings dependencies, and the old quota status bar and model refresh layers.

## Purpose

Registers a `neuralwatt` provider with OMP that connects to [Neuralwatt Cloud](https://api.neuralwatt.com/v1), an OpenAI-compatible inference API with energy transparency. The model catalog comes from OMP calling the provider's `fetchDynamicModels` (`extensions/provider/omp.ts`), which fetches `/v1/models`; a hardcoded fallback in `src/models/public-models.ts` covers offline first start.

## Stack

- TypeScript (strict mode), pnpm, Biome, Changesets
- OMP 19.2.1 (`omp.sh`), `@oh-my-pi/*` dev dependencies only

## Scripts

- `pnpm typecheck` - Type check
- `pnpm lint` - Lint
- `pnpm format` - Format code
- `pnpm test` - Run deterministic tests (no network)
- `pnpm check:models` - Compare the offline fallback table against the live API (not part of tests)
- `pnpm changeset` - Create changeset for versioning

## Structure

```
extensions/
  provider/
    index.ts                            # Provider extension entry point; registers the provider (always loaded)
    omp.ts                              # OMP ProviderConfig assembly: fetchDynamicModels, usage report, provider-scoped custom api, `/login neuralwatt` flow
    quota-store.ts                      # Quota state store
    usage.ts                            # OMP UsageProvider: `/v1/quota` -> normalized energy report
  flex-mode/
    index.ts                            # Extension entry
    command.ts                          # /neuralwatt:flex command registration
    flex-mode.ts                        # Standard <-> -flex variant switching for the current model
  command-quotas/
    index.ts                            # Extension entry (checks config, registers command)
    command.ts                          # /neuralwatt:quota command handler
    free-energy-history.ts              # Persisted daily free-energy history
    components/                         # TUI components (tabs, progress bar, display)
  quota-warnings/
    index.ts                            # Extension entry (checks config, observes ctx.model at session_start/turn_start)
    notifier.ts                         # Low quota / overage warning logic
  _shared/
    auth.ts                             # API key resolution (OMP credential store -> env var)
src/
  api/
    openai-completions.ts               # OpenAI-completions transport (re-adds /v1 to the origin-root baseUrl)
    anthropic-messages.ts               # Anthropic-messages transport (origin root; SDK appends /v1/messages)
    types.ts                            # Api handler types
  config/
    types.ts                            # Config schema types
    defaults.ts                         # Default resolved config
    settings.ts                         # Reads OMP plugin settings; caches the resolved config
    resolve.ts                          # Flat plugin settings -> resolved config (api/base-URL validators)
    index.ts                            # Config exports
  lib/
    neuralwatt-api.ts                   # Neuralwatt API helpers (anonymous-safe auth)
  models/
    index.ts                            # Re-exports
    catalog.ts                          # Catalog builder + overrides (chat-template compat)
    build.ts                            # Shared model builder utilities (thinkingLevelMap, maxTokens)
    public-models.ts                    # Offline fallback model table (first start without network)
  usage-report.ts                       # `/v1/quota` -> OMP UsageReport (energy limits in kWh)
  types/
    models-api.ts                       # /v1/models response types
    quota-api.ts                        # /v1/quota response types
    quota-result.ts                     # Quota fetch result types
  utils/
    quota-format.ts                     # USD, kWh, token number formatters
    quota-bar.ts                        # Quota severity and percent helpers
  provider.ts                           # Library entry: createApiHandler for both api surfaces
  context-overflow.ts                   # Context overflow detection (used by stream-simple)
  sse-quotas.ts                         # Quota header parsing from SSE
  rate-limit-error.ts                   # Rate limit error handling
  events.ts                             # Extension event constants, payloads, header parsing
  constants.ts                          # Shared constants
scripts/
  check-models.ts                       # Fallback-vs-live-API drift check (pnpm check:models)
  check-changesets.ts                   # Changeset presence check
.agents/skills/
  neuralwatt-models/
    SKILL.md                            # Skill for updating the static fallback model list (dev only)
```

## Extension loading

OMP loads the four extensions declared in `omp.extensions` in `package.json`: provider, flex-mode, command-quotas, quota-warnings. Settings are OMP plugin settings (schema in `package.json` under `omp.settings`), read at extension load via `getPluginSettings("omp-neuralwatt", cwd)`; unset keys fall back to the defaults in `src/config/resolve.ts`. The provider extension is always loaded. Feature extensions check the settings at startup; changing a setting applies on `/reload`. The quota command checks its enabled state when invoked.

Local development:

```bash
omp plugin link .                        # link the repo into an OMP home
omp --no-extensions -e ./extensions/provider/index.ts -e ./extensions/flex-mode/index.ts -e ./extensions/command-quotas/index.ts -e ./extensions/quota-warnings/index.ts
```

## Provider Configuration

- Provider name: `neuralwatt`
- Transport: `registerProvider` with a provider-scoped custom api id `neuralwatt-<api>`. The provider `baseUrl` is the origin root: `openai-completions` re-adds `/v1` in the wrapped stream, `anthropic-messages` uses the origin root directly because the Anthropic SDK appends `/v1/messages` itself.
- Base URL: `https://api.neuralwatt.com/v1`, overridable via the `apiBaseUrl` plugin setting. The configured base drives the catalog and quota fetches; OMP forces the origin-root form onto every registered model, and the stream wrapper re-adds `/v1` for openai-completions. Trailing slashes are stripped; non-http(s) values fall back to the default.
- API: `openai-completions` (default) or `anthropic-messages`, chosen via the `api` plugin setting; applies on `/reload`.
- Decision/classifier models register as OMP `judge` models on the native `typesafe` api (`<origin>/v1/systemone`).
- Auth: `omp login neuralwatt` or in-session `/login neuralwatt` prompts for an API key, validates it against `/v1/models`, and stores it in OMP's credential store. `NEURALWATT_API_KEY` also works; a saved login takes precedence.
- Every model uses `maxTokensField: "max_tokens"`. The fallback catalog sets `supportsDeveloperRole: false`; live catalog models follow the API's `developer_role` capability.

## Quota Tracking

Two sources of quota data:

1. **Response headers** - `after_provider_response` event captures `x-allowance-remaining-usd`, `x-budget-remaining-usd`, `x-request-cost-usd`, `x-cache-savings-usd`, `x-subscription-plan`, `x-energy-included`, `x-energy-remaining`, `x-energy-used` from every Neuralwatt response. Emitted as `neuralwatt:quotas:updated` events (throttled to 5s).

2. **API fetch** - `/v1/quota` endpoint returns full balance, usage, limits, and subscription info. Used for the `/neuralwatt:quota` command and initial session fetch. While the free-energy promo is active it also returns a top-level `daily_free_energy` block (`kwh_included/used/remaining`, `reset_at`, display-label `model_labels`); it is the only source that populates `dailyFreeEnergy`, since header and SSE snapshots never carry it. A snapshot whose `reset_at` has passed is treated as stale until the next fetch. The provider refetches at most once per 60s after responses on covered models (matched by registry display name against `model_labels`).

3. **OMP usage report** - `ProviderConfig.usage` turns `/v1/quota` into OMP's normalized `UsageReport`, so `/usage`, `omp usage`, the `usage` status-line segment, and credential health include the subscription and daily free-energy pools plus the credit balance. `UsageUnit` has no kWh, so energy limits use `unknown` (percent used in the UI) with the kWh amount in the label.

### Subscription vs credits

When a subscription is active, energy (kWh) is the primary billing method. Credits are on-demand top-up only. The quota warnings progress through the billing stages, each with its own alert key so a later stage suppresses the earlier one instead of re-reporting a depleted pool:

- Subscribed, not in overage: warn on subscription energy (kWh remaining).
- Daily free energy present and at/below `freeEnergyWarningPct`: warn on the day's allowance instead of the billing pool it feeds; re-arms daily via the UTC date in the alert key. Takes precedence over the stages below.
- Subscribed, in overage with an overage cap: warn about overage cap progress. Overage cost is derived from kWh usage (`kwh_used - kwh_included`) at a per-plan rate ($7.00-$8.50/kWh by plan and billing interval); remaining cap and % are computed against `limits.overage_limit_usd`. `subscription.in_overage` is a pure on/off flag with no spent counter, so progress is computed rather than read from the API. Credits are not warned here because a cap means they are never reached.
- Subscribed, in overage with no cap: warn on balance credits (overage draws down the balance directly at the per-plan rate).
- No subscription with an overage cap: warn on overage cap progress. All kWh are billable at the unsubscribed rate of $10/kWh, computed from `usage.current_month.energy_kwh`.
- No subscription with no cap: warn on credits.

Usage totals (monthly/lifetime cost in USD) are deliberately not used as a threshold basis: they are not directly tied to the subscription's kWh quota. Unknown plans fall back to the Standard monthly rate; the unsubscribed rate is $10/kWh.

### Quota warnings and model switches

OMP has no extension model-select event. The quota-warnings extension observes `ctx.model` at `session_start` and `turn_start` and re-evaluates warnings when the model changes.

The provider extension also keeps a session energy counter from SSE `: energy` comments and shows it in the footer through `ctx.ui.setStatus` (`energyStatus` setting). OMP has no model-select event, so it refreshes at `turn_start` and is cleared on `session_shutdown`.

### Quota tabs

- **Subscription**: plan details, energy quota with progress bar, billing period, daily free energy (when the promo block is present). Only shown when subscribed.
- **Credits**: credit balance with progress bar, accounting method.
- **Usage & Key**: monthly usage (cost, requests, tokens, energy), API key info, key allowance, rate limits. Always shown.
- **History**: 30-day bar chart of daily free-energy use from the persisted history. Shown when `quotaHistoryTab` is on and at least one day is recorded.

## Settings

Settings are OMP plugin settings: `/settings` → **Plugins** → omp-neuralwatt, or `omp plugin config list|get|set|delete omp-neuralwatt [key] [value]` on the CLI (`omp plugin config validate` checks the values):
- **API surface** (`api`): `openai-completions` or `anthropic-messages`
- **Quota command** (`quotaCommand`): Show/hide `/neuralwatt:quota` command
- **Quota warnings** (`quotaWarnings`): Enable/disable low quota notifications
- **Free-energy warnings** (`freeEnergyWarnings`, `freeEnergyWarningPct`): Toggle and threshold for daily free-energy warnings
- **Energy status** (`energyStatus`): Show/hide the live session energy (kWh) in the footer (off by default)
- **Energy visuals**: `energyWorkingMessage` (energy in the streaming spinner text, off by default), `energySparkline` (per-turn energy sparkline above the editor), `freeEnergyBattery` (daily free-energy battery in the footer), `sessionSummary` (energy and cost notice on exit). Logic in `extensions/provider/visuals.ts`.
- **Flex nudge** (`flexNudge`, `flexNudgePct`): widget suggesting the `-flex` variant when the pool being spent is at or below the threshold; `ctrl+alt+f` switches. Logic in `extensions/flex-mode/nudge.ts`.

The provider itself cannot be disabled. The `apiBaseUrl` plugin setting overrides the base URL; a non-http(s) value falls back to the default. Global values live in OMP's plugin runtime settings; per-project overrides go in the nearest ancestor `.omp/plugin-overrides.json` from cwd. Changes apply on `/reload`.

## Model catalog

The live catalog is fetched from `/v1/models` by `fetchDynamicModels` in `extensions/provider/omp.ts`, which replaces the fallback registered by `catalog.ts`. `NEURALWATT_MODELS` in `public-models.ts` is the offline fallback for first start only. There is no background refresh layer, no persisted model cache, and no manual model-update command.

`catalog.ts` applies per-model overrides: chat-template compat for Qwen3.8. Flex pricing ships discounted in `/v1/models`; the fallback mirrors it via `costMultiplier: 0.65` per `-flex` variant. See `.agents/skills/neuralwatt-models/SKILL.md` for keeping the fallback in sync.

When the `api` plugin setting is `anthropic-messages`, the same canonical catalog is stamped at read time by `src/api/anthropic-messages.ts` (origin-root baseUrl, adaptive-thinking config, thinking map built by `buildAnthropicThinkingLevelMap` from the reasoning contract's `supported_efforts` + `effort_aliases`; aliases are needed here because vLLM's effort enum accepts only native values). Reasoning off is expressed as `chat_template_kwargs.enable_thinking=false` by that module's payload injector, because the vLLM-backed endpoint accepts but ignores `thinking:{type:"disabled"}`. The api is resolved once at extension load; the plugin settings tell the user to run `/reload` after changing it.

The openai-completions surface has its own payload injector in `src/api/openai-completions.ts` for reasoning replay: the API streams chain-of-thought in `reasoning`, the OMP transport records that field name as the thinking signature and replays prior thinking under it, but the served chat templates render only `reasoning_content`, so the injector renames the field on the wire. It is a move, not a copy: the gateway prefers an empty `reasoning_content` over a populated `reasoning` when both are present.

Drift between the fallback and the live API is a non-blocking, notify-me concern (the runtime syncs from the API). `scripts/check-models.ts` (`pnpm check:models`) compares them and exits 1 with a markdown report on drift; the `model-sync` workflow runs it twice daily and opens a `model-sync` issue. The deterministic invariant, derivation, and unit tests stay in the blocking CI suite.
