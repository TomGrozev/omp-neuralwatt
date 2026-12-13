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
    index.ts                            # Provider extension entry point; registers the provider + settings (always loaded)
    omp.ts                              # OMP ProviderConfig assembly: fetchDynamicModels, provider-scoped custom api, `/login neuralwatt` flow
    quota-store.ts                      # Quota state store
    commands/settings/index.ts          # /neuralwatt:settings command
    commands/settings/api-base-url.ts   # apiBaseUrl row (live probe of <base>/models)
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
    config/
      index.ts                          # Shared config exports
      loader.ts                         # ConfigLoader setup (global + project scopes)
      migration/                        # Config migrations (each typed against its own historical shape)
src/
  api/
    openai-completions.ts               # OpenAI-completions transport (re-adds /v1 to the origin-root baseUrl)
    anthropic-messages.ts               # Anthropic-messages transport (origin root; SDK appends /v1/messages)
    types.ts                            # Api handler types
  config/
    types.ts                            # Config schema types
    defaults.ts                         # Default resolved config
    resolve.ts                          # Flat defaults -> resolved config
    index.ts                            # Config exports
  lib/
    neuralwatt-api.ts                   # Neuralwatt API helpers (anonymous-safe auth)
  models/
    index.ts                            # Re-exports
    catalog.ts                          # Catalog builder + overrides (chat-template compat)
    build.ts                            # Shared model builder utilities (thinkingLevelMap, maxTokens)
    public-models.ts                    # Offline fallback model table (first start without network)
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

OMP loads the four extensions declared in `omp.extensions` in `package.json`: provider, flex-mode, command-quotas, quota-warnings. They all call `await configLoader.load()` at startup (idempotent). The provider extension is always loaded and registers settings. Feature extensions check config at startup and listen for `neuralwatt:config:updated` events to toggle behavior at runtime. The quota command checks its live enabled state when invoked.

Extensions self-register via `neuralwatt:extensions:register` events when the provider requests them (`neuralwatt:extensions:request`). This lets the settings UI show which features are actually loaded.

Local development:

```bash
omp plugin link .                        # link the repo into an OMP home
omp --no-extensions -e ./extensions/provider/index.ts -e ./extensions/flex-mode/index.ts -e ./extensions/command-quotas/index.ts -e ./extensions/quota-warnings/index.ts
```

## Provider Configuration

- Provider name: `neuralwatt`
- Transport: `registerProvider` with a provider-scoped custom api id `neuralwatt-<api>`. The provider `baseUrl` is the origin root: `openai-completions` re-adds `/v1` in the wrapped stream, `anthropic-messages` uses the origin root directly because the Anthropic SDK appends `/v1/messages` itself.
- Base URL: `https://api.neuralwatt.com/v1`, overridable via `provider.apiBaseUrl`. The configured base drives the catalog and quota fetches; OMP forces the origin-root form onto every registered model, and the stream wrapper re-adds `/v1` for openai-completions. Trailing slashes are stripped; non-http(s) values fall back to the default.
- API: `openai-completions` (default) or `anthropic-messages`, chosen in settings; applies on `/reload`.
- Decision/classifier models register as OMP `judge` models on the native `typesafe` api (`<origin>/v1/systemone`).
- Auth: `omp login neuralwatt` or in-session `/login neuralwatt` prompts for an API key, validates it against `/v1/models`, and stores it in OMP's credential store. `NEURALWATT_API_KEY` also works; a saved login takes precedence.
- Every model uses `maxTokensField: "max_tokens"`. The fallback catalog sets `supportsDeveloperRole: false`; live catalog models follow the API's `developer_role` capability.

## Quota Tracking

Two sources of quota data:

1. **Response headers** - `after_provider_response` event captures `x-allowance-remaining-usd`, `x-budget-remaining-usd`, `x-request-cost-usd`, `x-cache-savings-usd`, `x-subscription-plan`, `x-energy-included`, `x-energy-remaining`, `x-energy-used` from every Neuralwatt response. Emitted as `neuralwatt:quotas:updated` events (throttled to 5s).

2. **API fetch** - `/v1/quota` endpoint returns full balance, usage, limits, and subscription info. Used for the `/neuralwatt:quota` command and initial session fetch. While the free-energy promo is active it also returns a top-level `daily_free_energy` block (`kwh_included/used/remaining`, `reset_at`, display-label `model_labels`); it is the only source that populates `dailyFreeEnergy`, since header and SSE snapshots never carry it. A snapshot whose `reset_at` has passed is treated as stale until the next fetch. The provider refetches at most once per 60s after responses on covered models (matched by registry display name against `model_labels`).

### Subscription vs credits

When a subscription is active, energy (kWh) is the primary billing method. Credits are on-demand top-up only. The quota warnings progress through the billing stages, each with its own alert key so a later stage suppresses the earlier one instead of re-reporting a depleted pool:

- Subscribed, not in overage: warn on subscription energy (kWh remaining).
- Daily free energy present and at/below `quotaWarnings.freeEnergy.warningPct`: warn on the day's allowance instead of the billing pool it feeds; re-arms daily via the UTC date in the alert key. Takes precedence over the stages below.
- Subscribed, in overage with an overage cap: warn about overage cap progress. Overage cost is derived from kWh usage (`kwh_used - kwh_included`) at a per-plan rate ($7.00-$8.50/kWh by plan and billing interval); remaining cap and % are computed against `limits.overage_limit_usd`. `subscription.in_overage` is a pure on/off flag with no spent counter, so progress is computed rather than read from the API. Credits are not warned here because a cap means they are never reached.
- Subscribed, in overage with no cap: warn on balance credits (overage draws down the balance directly at the per-plan rate).
- No subscription with an overage cap: warn on overage cap progress. All kWh are billable at the unsubscribed rate of $10/kWh, computed from `usage.current_month.energy_kwh`.
- No subscription with no cap: warn on credits.

Usage totals (monthly/lifetime cost in USD) are deliberately not used as a threshold basis: they are not directly tied to the subscription's kWh quota. Unknown plans fall back to the Standard monthly rate; the unsubscribed rate is $10/kWh.

### Quota warnings and model switches

OMP has no extension model-select event. The quota-warnings extension observes `ctx.model` at `session_start` and `turn_start` and re-evaluates warnings when the model changes.

### Quota tabs

- **Subscription**: plan details, energy quota with progress bar, billing period, daily free energy (when the promo block is present). Only shown when subscribed.
- **Credits**: credit balance with progress bar, accounting method.
- **Usage & Key**: monthly usage (cost, requests, tokens, energy), API key info, key allowance, rate limits. Always shown.

## Settings

`/neuralwatt:settings` edits the global config (`<agent dir>/extensions/neuralwatt.json`) and allows toggling:
- **API surface** (`provider.api`): `openai-completions` or `anthropic-messages`; applies on `/reload`
- **Quota command** (`quotaCommand.enabled`): Show/hide `/neuralwatt:quota` command
- **Quota warnings** (`quotaWarnings.enabled`): Enable/disable low quota notifications
- **Free-energy warnings** (`quotaWarnings.freeEnergy.{enabled,warningPct}`): Toggle and threshold for daily free-energy warnings

The provider itself cannot be disabled. `provider.apiBaseUrl` is a free-text row that live-probes `<base>/models` before saving; empty resets to the direct upstream. Project config lives in the nearest ancestor `.omp/extensions/neuralwatt.json` from cwd. Existing flat config files are migrated to the nested shape automatically, with a backup written next to the migrated config.

## Model catalog

The live catalog is fetched from `/v1/models` by `fetchDynamicModels` in `extensions/provider/omp.ts`, which replaces the fallback registered by `catalog.ts`. `NEURALWATT_MODELS` in `public-models.ts` is the offline fallback for first start only. There is no background refresh layer, no persisted model cache, and no manual model-update command.

`catalog.ts` applies per-model overrides: chat-template compat for Qwen3.8. Flex pricing ships discounted in `/v1/models`; the fallback mirrors it via `costMultiplier: 0.65` per `-flex` variant. See `.agents/skills/neuralwatt-models/SKILL.md` for keeping the fallback in sync.

When `provider.api` is `anthropic-messages`, the same canonical catalog is stamped at read time by `src/api/anthropic-messages.ts` (origin-root baseUrl, adaptive-thinking config, thinking map built by `buildAnthropicThinkingLevelMap` from the reasoning contract's `supported_efforts` + `effort_aliases`; aliases are needed here because vLLM's effort enum accepts only native values). Reasoning off is expressed as `chat_template_kwargs.enable_thinking=false` by that module's payload injector, because the vLLM-backed endpoint accepts but ignores `thinking:{type:"disabled"}`. The api is resolved once at extension load; `/neuralwatt:settings` tells the user to run `/reload` after changing it.

The openai-completions surface has its own payload injector in `src/api/openai-completions.ts` for reasoning replay: the API streams chain-of-thought in `reasoning`, the OMP transport records that field name as the thinking signature and replays prior thinking under it, but the served chat templates render only `reasoning_content`, so the injector renames the field on the wire. It is a move, not a copy: the gateway prefers an empty `reasoning_content` over a populated `reasoning` when both are present.

Drift between the fallback and the live API is a non-blocking, notify-me concern (the runtime syncs from the API). `scripts/check-models.ts` (`pnpm check:models`) compares them and exits 1 with a markdown report on drift; the `model-sync` workflow runs it twice daily and opens a `model-sync` issue. The deterministic invariant, derivation, and unit tests stay in the blocking CI suite.

### Config migrations

Three migrations handle config schema evolution (flat to nested, legacy key renames, sub-bar removal). Each is typed against its own historical input shape.
