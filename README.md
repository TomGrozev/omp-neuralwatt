# Neuralwatt for OMP

> This fork is OMP-only. Support for the Pi coding agent, including the legacy `pi`/`omp` host split, was dropped.

A suite of [OMP](https://omp.sh) extensions that adds [Neuralwatt](https://portal.neuralwatt.com/auth/register?ref=NW-ALIOU-Q7MF) as a model provider, giving you access to open-source models through an OpenAI-compatible API with energy transparency.

The package ships four extensions, declared in `package.json` under `omp.extensions`; OMP loads each independently:

- **provider**: registers the `neuralwatt` provider, its model catalog, and login flow
- **flex-mode**: `/neuralwatt:flex` toggles the current model between its standard and `-flex` variant
- **command-quotas**: `/neuralwatt:quota` inspects your usage
- **quota-warnings**: notifications when credits or energy run low

## Installation

### Get API Key

Sign up [here](https://portal.neuralwatt.com/auth/register?ref=NW-ALIOU-Q7MF) to get an API key (referral link).

### Install Extension

Install the package with your OMP package manager. OMP reads the `omp.extensions` list from the package's `package.json` and loads each extension from it, with no extra wiring needed.

```bash
omp plugin install npm:omp-neuralwatt
```

For local development, link the repository instead:

```bash
omp plugin link .
```

### Authenticate

```bash
omp login neuralwatt
```

Or in-session with `/login neuralwatt` (paste your API key; it is validated against the gateway and stored in OMP's credential store). `NEURALWATT_API_KEY` also works. A saved login takes precedence over the env var.

## Usage

Once installed, select `neuralwatt` as your provider and pick a model:

```
/model neuralwatt kimi-k3.1-pro
```

### API surface

Neuralwatt serves every model on two APIs. Pick one in `/settings` → **Plugins** → omp-neuralwatt (or set the `api` plugin setting):

- `openai-completions` (default): the OpenAI-compatible `chat/completions` endpoint.
- `anthropic-messages`: the Anthropic-compatible `POST /v1/messages` endpoint (vLLM-backed), which streams native tool use and thinking blocks.

Both use the same model ids. The setting applies on `/reload`. Cost, energy, and quota tracking work on both.

### Quota Command

Check your API usage at a glance:

```
/neuralwatt:quota
```

The quota command shows three tabs:
- **Subscription** (when subscribed): plan details, energy quota with progress bar, billing period, daily free energy (when the promo block is present)
- **Credits**: credit balance with progress bar, accounting method
- **Usage & Key**: monthly usage (cost, requests, tokens, energy), API key info, key allowance, rate limits
- **History** (toggle with `quotaHistoryTab`): a 30-day bar chart of daily free-energy use, today highlighted


### Energy in OMP

Neuralwatt bills by energy, so the package also feeds kWh into OMP itself:

- **Footer** (off by default): a live `energy <kWh> this session` status, summed from the stream's `: energy` comments (toggle with `energyStatus`).
- **Spinner** (off by default): the streaming spinner reads `⚡ <energy> · working…` while a reply streams (`energyWorkingMessage`).
- **Sparkline**: a one-line chart of energy per turn above the editor, e.g. `⚡ ▂▃▅▂▇ 14.2 Wh` (`energySparkline`).
- **Free-energy battery**: the daily free-energy allowance in the footer, e.g. `🔋 ▰▰▰▱▱ 61% · resets 4h12m`, yellow then red near `freeEnergyWarningPct` (`freeEnergyBattery`).
- **Session summary**: on exit, a notice with the session's energy, cost, and cache savings (`sessionSummary`).
- **`/usage` and `omp usage`**: the subscription, daily free-energy, and credit limits from `/v1/quota`. Energy pools report percent used, with the kWh amount in the limit label; OMP has no kWh usage unit.
- **Status line**: add `usage` to `statusLine.leftSegments` or `statusLine.rightSegments` in OMP's settings to show the energy quota percentage.

OMP's built-in `cost` segment, footer total, and `/session` cost are token-price dollar estimates and cannot be relabelled by an extension. Hide the `cost` segment in OMP's status-line settings if you want energy-only figures; the actual billed energy remains available above.

### Flex Mode

Toggle the current model between standard and flex serving:

```
/neuralwatt:flex
```

Flex models run on the same hardware at discounted prices, admitted on spare capacity; a non-streaming request to a `-flex` model silently falls back to standard tier and standard price.

When the quota you are spending (daily free energy, then subscription energy, then credits) drops to `flexNudgePct` or below, a widget above the editor suggests the flex variant of the current model. A spent daily free allowance hands the widget to the plan quota it bills next, so it never reports a stale 0% while you still have plan energy. Press `ctrl+alt+f` to switch. Turn it off with `flexNudge`.

### Quota Warnings

When enabled, the extension notifies you when credits or energy are running low. With an active subscription, only energy warnings fire (credits are on-demand top-up only).

## Settings

Configure features with the OMP plugin settings: `/settings` → **Plugins** → omp-neuralwatt, or `omp plugin config set omp-neuralwatt <key> <value>` on the CLI:

- **API** (`api`): Choose between `openai-completions` (default) and `anthropic-messages`
- **API base URL** (`apiBaseUrl`): Send requests to a different base URL, such as a gateway; a non-http(s) value falls back to the default
- **Quota command** (`quotaCommand`): Show/hide `/neuralwatt:quota`
- **Quota warnings** (`quotaWarnings`): Enable/disable low quota notifications
- **Free-energy warnings** (`freeEnergyWarnings`, `freeEnergyWarningPct`): Toggle and threshold for daily free-energy warnings
- **Energy status** (`energyStatus`): Show/hide the live session energy (kWh) in the footer
- **Energy visuals** (`energyWorkingMessage`, `energySparkline`, `freeEnergyBattery`, `sessionSummary`): Toggle each energy visual described in [Energy in OMP](#energy-in-omp)
- **Quota history tab** (`quotaHistoryTab`): Show/hide the History tab in `/neuralwatt:quota`
- **Flex nudge** (`flexNudge`, `flexNudgePct`): Toggle and threshold for the flex suggestion

Global values live in OMP's plugin runtime settings; per-project overrides go in `.omp/plugin-overrides.json`. Changes apply on `/reload`.

The provider itself cannot be disabled; it is always loaded.

## Model catalog

The extension registers a hardcoded public model list (`src/models/public-models.ts`) without network access, so it works offline on first start. OMP replaces that fallback with the live catalog by calling the provider's `fetchDynamicModels`, which fetches `/v1/models` (authenticated when an API key is configured, so key-scoped models appear too).

To update the fallback table, run `pnpm check:models`, which compares the hardcoded definitions against the live API. See `.agents/skills/neuralwatt-models/SKILL.md` for the full workflow.

## Development

```bash
pnpm install
pnpm run typecheck
pnpm run lint
pnpm run test
pnpm run check:models   # compare the built-in model list with the live API
```

## Requirements

- OMP 19.2.1+
- Neuralwatt API key (stored in OMP's credential store or via `NEURALWATT_API_KEY`)

## Links

- [Neuralwatt](https://portal.neuralwatt.com/auth/register?ref=NW-ALIOU-Q7MF)
- [Neuralwatt API Docs](https://docs.neuralwatt.com/quickstart.md)
- [OMP](https://omp.sh)

## Credits

This project is a fork of [pi-neuralwatt](https://github.com/aliou/pi-neuralwatt) (MIT), and builds on its original work.
