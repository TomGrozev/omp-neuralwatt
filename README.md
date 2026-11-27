![banner](https://assets.aliou.me/github/aliou/pi-neuralwatt/banner.png)

# Neuralwatt for OMP

> This fork is OMP-only. Support for the Pi coding agent, including the legacy `pi`/`omp` host split, was dropped.

An [OMP](https://omp.sh) extension that adds [Neuralwatt](https://portal.neuralwatt.com/auth/register?ref=NW-ALIOU-Q7MF) as a model provider, giving you access to open-source models through an OpenAI-compatible API with energy transparency.

## Installation

### Get API Key

Sign up [here](https://portal.neuralwatt.com/auth/register?ref=NW-ALIOU-Q7MF) to get an API key (referral link).

### Install Extension

```bash
# From npm
omp plugin install npm:@aliou/pi-neuralwatt

# Local development
omp plugin link .
```

Or run the extensions one-off without installing:

```bash
omp --no-extensions -e ./extensions/provider/index.ts -e ./extensions/command-quotas/index.ts -e ./extensions/quota-warnings/index.ts
```

### Authenticate

```bash
omp login neuralwatt
```

Or in-session with `/login neuralwatt` (paste your API key; it is validated against the gateway and stored in OMP's credential store). `NEURALWATT_API_KEY` also works. A saved login takes precedence over the env var.

## Usage

Once installed, select `neuralwatt` as your provider and choose from available models:

```
/model neuralwatt meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8
```

### API surface

Neuralwatt serves every model on two APIs. Pick one via `/neuralwatt:settings` → **API** (or set `provider.api` in the extension config):

- `openai-completions` (default): the OpenAI-compatible `chat/completions` endpoint
- `anthropic-messages`: the Anthropic-compatible `POST /v1/messages` endpoint (vLLM-backed), which streams native tool use and thinking blocks.

The setting swaps the whole provider (same model ids on both sides) and applies on `/reload`. Usage/cost accounting and quota tracking work on both surfaces: per-request quota headers only exist on chat-completions responses, while `/v1/messages` streams carry the same data as `: energy` / `: cost` SSE comments.

### Quota Command

Check your API usage at a glance:

```
/neuralwatt:quota
```

The quota command shows three tabs:
- **Subscription** (when subscribed): plan details, energy quota with progress bar, billing period
- **Credits**: credit balance with progress bar, accounting method
- **Usage & Key**: monthly usage (cost, requests, tokens, energy), API key info, key allowance, rate limits

https://github.com/user-attachments/assets/a8994940-c467-4744-a0f2-833cb63923ff

### Quota Warnings

When enabled, the extension notifies you when credits or energy are running low. When you have an active subscription, only energy warnings fire (credits are on-demand top-up only). Warnings use escalation on severity transitions and have a cooldown for `warning` level.

## Settings

Configure features with `/neuralwatt:settings`:

- **API**: Choose between `openai-completions` (default) and `anthropic-messages`; applies on `/reload`
- **Quota command**: Show/hide `/neuralwatt:quota`
- **Quota warnings**: Enable/disable low quota notifications

The provider itself cannot be disabled; it is always loaded.

Configuration lives in `~/.omp/agent/extensions/neuralwatt.json` (or `$PI_CODING_AGENT_DIR/extensions/neuralwatt.json`) globally and `.omp/extensions/neuralwatt.json` per project. The command edits the global config. Existing flat config files are migrated automatically, with a backup written next to the migrated config.

### Model Catalog

Neuralwatt registers its hardcoded public models without network access. OMP replaces that fallback with the live catalog by calling the provider's `fetchDynamicModels`, which fetches `/v1/models` (authenticated when an API key is configured).

## Adding or Updating Models

Public models are hardcoded in `extensions/provider/models/public-models.ts` as the offline fallback. To update:

1. Run `pnpm check:models`, which compares the hardcoded definitions against the live `/v1/models` API
2. Fix any discrepancies (missing models, changed context windows)
3. Re-run `pnpm check:models` to confirm

See `.agents/skills/neuralwatt-models/SKILL.md` for the full workflow.

## Development

### Setup

```bash
git clone https://github.com/aliou/pi-neuralwatt.git
cd pi-neuralwatt

# Install dependencies (sets up pre-commit hooks)
pnpm install && pnpm prepare
```

Pre-commit hooks run on every commit:
- TypeScript type checking
- Biome linting
- Biome formatting with auto-fix

### Commands

```bash
# Type check
pnpm run typecheck

# Lint
pnpm run lint

# Format
pnpm run format

# Test
pnpm run test
```

## Release

This repository uses [Changesets](https://github.com/changesets/changesets) for versioning.

## Requirements

- OMP 19.2.1+
- Neuralwatt API key (stored in OMP's credential store or via `NEURALWATT_API_KEY`)

## Links

- [Neuralwatt](https://portal.neuralwatt.com/auth/register?ref=NW-ALIOU-Q7MF)
- [Neuralwatt API Docs](https://docs.neuralwatt.com/quickstart.md)
- [OMP](https://omp.sh)
