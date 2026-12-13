# Neuralwatt for OMP

> This fork is OMP-only. Support for the Pi coding agent, including the legacy `pi`/`omp` host split, was dropped.

A suite of [OMP](https://omp.sh) extensions that adds [Neuralwatt](https://portal.neuralwatt.com/auth/register?ref=NW-ALIOU-Q7MF) as a model provider, giving you access to open-source models through an OpenAI-compatible API with energy transparency.

The package ships four extensions, declared in `package.json` under `omp.extensions`; OMP loads each independently:

- **provider**: registers the `neuralwatt` provider, its model catalog, login flow, and `/neuralwatt:settings`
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

Neuralwatt serves every model on two APIs. Pick one in `/neuralwatt:settings` → **API** (or set `provider.api` in the extension config):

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

### Flex Mode

Toggle the current model between standard and flex serving:

```
/neuralwatt:flex
```

Flex models run on the same hardware at discounted prices, admitted on spare capacity; a non-streaming request to a `-flex` model silently falls back to standard tier and standard price.

### Quota Warnings

When enabled, the extension notifies you when credits or energy are running low. With an active subscription, only energy warnings fire (credits are on-demand top-up only).

## Settings

Configure features with `/neuralwatt:settings`:

- **API**: Choose between `openai-completions` (default) and `anthropic-messages`; applies on `/reload`
- **API base URL**: Send requests to a different base URL, such as a gateway; empty uses the Neuralwatt API
- **Quota command**: Show/hide `/neuralwatt:quota`
- **Quota warnings**: Enable/disable low quota notifications

The provider itself cannot be disabled; it is always loaded.

## Configuration

Config lives in `<agent dir>/extensions/neuralwatt.json` globally and in the nearest ancestor `.omp/extensions/neuralwatt.json` per project. `/neuralwatt:settings` edits the global config. Existing flat config files are migrated to the nested shape automatically, with a backup written next to the migrated config.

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
