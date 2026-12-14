<p align="center">
  <img src="assets/banner.svg" alt="omp-neuralwatt: Neuralwatt models in OMP, with energy you can see" width="640">
</p>

<p align="center">
  <a href="https://github.com/TomGrozev/omp-neuralwatt/actions/workflows/ci.yml"><img src="https://github.com/TomGrozev/omp-neuralwatt/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/OMP-19.2.1%2B-blueviolet.svg" alt="OMP 19.2.1+">
</p>

Neuralwatt models in OMP, with energy you can see. A suite of OMP extensions that adds [Neuralwatt](https://portal.neuralwatt.com/auth/register) as a model provider: open-source models through an OpenAI-compatible API, billed by energy instead of tokens.

## Features

| Extension | What it does |
| --- | --- |
| **provider** | Registers the `neuralwatt` provider, its model catalog, and the login flow. Always loaded. |
| **flex-mode** | `/neuralwatt:flex` toggles the current model between its standard and `-flex` variant. |
| **command-quotas** | `/neuralwatt:quota` shows your subscription, credits, and usage in a tabbed panel. |
| **quota-warnings** | Notifies you when credits, energy, or the overage cap run low. |

## Quick start

1. Get an API key: [sign up at portal.neuralwatt.com](https://portal.neuralwatt.com/auth/register).
2. Install the package with your OMP package manager. OMP reads the `omp.extensions` list from the package's `package.json` and loads each extension from it:

   ```bash
   omp plugin install npm:omp-neuralwatt
   ```

3. Log in. Paste your API key; it is validated against the gateway and stored in OMP's credential store:

   ```bash
   omp login neuralwatt
   ```

   Or run `/login neuralwatt` in a session. `NEURALWATT_API_KEY` also works; a saved login takes precedence.

Then pick a model:

```
/model neuralwatt kimi-k3.1-pro
```

## API surface

Neuralwatt serves every model on two APIs. Pick one in `/settings` under **Plugins** → omp-neuralwatt (or set the `api` plugin setting):

- `openai-completions` (default): the OpenAI-compatible `chat/completions` endpoint.
- `anthropic-messages`: the Anthropic-compatible `POST /v1/messages` endpoint (vLLM-backed), which streams native tool use and thinking blocks.

Both use the same model ids, and the setting applies on `/reload`. Cost, energy, and quota tracking work on both.

## Quota command

Check your usage at a glance:

```
/neuralwatt:quota
```

<p align="center">
  <img src="assets/quota.svg" alt="The /neuralwatt:quota TUI with its tabs: Subscription, Credits, Usage &amp; Key, History" width="640">
</p>

The command shows four tabs:

- **Subscription** (when subscribed): plan details, energy quota with a progress bar, billing period, and daily free energy when the promo block is present.
- **Credits**: credit balance with a progress bar and the accounting method.
- **Usage & Key**: monthly usage (cost, requests, tokens, energy), API key info, key allowance, and rate limits.
- **History** (toggle with `quotaHistoryTab`): a 30-day bar chart of daily free-energy use, with today highlighted.

## Energy in OMP

Neuralwatt bills by energy, so the package also feeds kWh into OMP itself.

<p align="center">
  <img src="assets/energy.svg" alt="Energy visuals in OMP: a sparkline above the editor, spinner text, and a footer battery" width="640">
</p>

- **Sparkline** (`energySparkline`): a one-line chart of energy per turn above the editor, scaled to the largest turn, e.g. `⚡ ▃▄▆▃█▆▄ 14.2 Wh`.
- **Spinner** (`energyWorkingMessage`, off by default): the streaming spinner reads `⚡ <energy> · working…` while a reply streams.
- **Free-energy battery** (`freeEnergyBattery`): the daily free-energy allowance in the footer, e.g. `🔋 ▰▰▰▱▱ 61% · resets 4h12m`; yellow, then red, near `freeEnergyWarningPct`.
- **Footer status** (`energyStatus`, off by default): a live `energy <kWh> this session` status, summed from the stream's `: energy` comments.
- **Session summary** (`sessionSummary`): on exit, a notice with the session's energy, cost, and cache savings.
- **`/usage` and `omp usage`**: the subscription, daily free-energy, and credit limits from `/v1/quota`. Energy pools report percent used, with the kWh amount in the limit label; OMP has no kWh usage unit.
- **Status line**: add `usage` to `statusLine.leftSegments` or `statusLine.rightSegments` in OMP's settings to show the energy quota percentage.

<details>
<summary>About OMP's built-in <code>cost</code> segment</summary>

OMP's built-in `cost` segment, footer total, and `/session` cost are token-price dollar estimates and cannot be relabelled by an extension. Hide the `cost` segment in OMP's status-line settings if you want energy-only figures; the actual billed energy remains available above.

</details>

## Flex mode

Flex models run on the same hardware at discounted prices, admitted on spare capacity. Toggle the current model:

```
/neuralwatt:flex
```

<p align="center">
  <img src="assets/flex-nudge.svg" alt="The flex nudge widget above the editor, suggesting the -flex variant with the ctrl+alt+f hint" width="640">
</p>

When the quota you are spending (daily free energy, then subscription energy, then credits) drops to `flexNudgePct` or below, a widget above the editor suggests the flex variant of the current model. A spent daily free allowance hands the widget to the plan quota it bills next, so it never reports a stale 0% while you still have plan energy. Press `ctrl+alt+f` to switch. Turn it off with `flexNudge`.

A non-streaming request to a `-flex` model silently falls back to standard tier and standard price.

## Quota warnings

When enabled, the extension notifies you when credits or energy run low. With an active subscription, only energy warnings fire, because credits are on-demand top-up only.

## Settings

Configure features in `/settings` under **Plugins** → omp-neuralwatt, or on the CLI with `omp plugin config set omp-neuralwatt <key> <value>`. Global values live in OMP's plugin runtime settings; per-project overrides go in `.omp/plugin-overrides.json`. Changes apply on `/reload`. The provider itself cannot be disabled.

| Setting | Key | Default | What it does |
| --- | --- | --- | --- |
| API | `api` | `openai-completions` | API surface serving model requests; the other value is `anthropic-messages`. |
| API base URL | `apiBaseUrl` | `https://api.neuralwatt.com/v1` | Base URL for catalog and quota requests; a non-http(s) value falls back to the default. |
| Quota command | `quotaCommand` | `true` | Show or hide `/neuralwatt:quota`. |
| Quota warnings | `quotaWarnings` | `true` | Notify when credits, energy, or the overage cap run low. |
| Free-energy warnings | `freeEnergyWarnings` | `true` | Warn when the daily free-energy allowance runs low. |
| Free-energy warning threshold | `freeEnergyWarningPct` | `20` | Remaining free-energy percentage that triggers the warning (0–100). |
| Energy status | `energyStatus` | `false` | Show live session energy (kWh) in the footer. |
| Energy spinner | `energyWorkingMessage` | `false` | Show live session energy in the streaming spinner text. |
| Energy sparkline | `energySparkline` | `true` | Show a per-turn energy sparkline above the editor. |
| Free-energy battery | `freeEnergyBattery` | `true` | Show the daily free-energy allowance as a battery in the footer. |
| Quota history tab | `quotaHistoryTab` | `true` | Show a 30-day free-energy history tab in `/neuralwatt:quota`. |
| Flex nudge | `flexNudge` | `true` | Suggest the cheaper `-flex` variant when quota runs low. |
| Flex nudge threshold | `flexNudgePct` | `20` | Remaining quota percentage that shows the flex suggestion (0–100). |
| Session summary | `sessionSummary` | `true` | Show an energy and cost summary when the session ends. |

## Model catalog

The extension registers a hardcoded public model list (`src/models/public-models.ts`) without network access, so it works offline on first start. OMP replaces that fallback with the live catalog by calling the provider's `fetchDynamicModels`, which fetches `/v1/models` (authenticated when an API key is configured, so key-scoped models appear too).

<details>
<summary>Keeping the fallback table in sync</summary>

To update the fallback table, run `pnpm check:models`, which compares the hardcoded definitions against the live API. See `.agents/skills/neuralwatt-models/SKILL.md` for the full workflow.

</details>

## Development

Link the checkout into OMP instead of installing from npm:

```bash
omp plugin link .
```

Checks:

```bash
pnpm install
pnpm run typecheck
pnpm run lint
pnpm run test
pnpm run check:models   # compare the built-in model list with the live API
```

## Requirements

- OMP 19.2.1+
- A Neuralwatt API key, stored in OMP's credential store or set via `NEURALWATT_API_KEY`

## Links

- [Neuralwatt sign-up](https://portal.neuralwatt.com/auth/register)
- [Neuralwatt API docs](https://docs.neuralwatt.com/quickstart.md)
- [OMP](https://omp.sh)

## Acknowledgements

Originally based on [pi-neuralwatt](https://github.com/aliou/pi-neuralwatt) by Aliou Diallo (MIT).

## License

MIT. See [LICENSE](LICENSE).
