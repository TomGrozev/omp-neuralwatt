---
"@aliou/pi-neuralwatt": major
---

Make the extension OMP-only. Pi support, its host-detection shim, pi-tui components, and the pi-specific settings/UI dependencies are removed. The package now declares `omp.extensions` and registers the provider through OMP's `registerProvider` API.

- Install with `omp plugin install npm:@aliou/pi-neuralwatt`; authenticate with `omp login neuralwatt` or `NEURALWATT_API_KEY`.
- The provider registers under a custom api id, so OMP routes requests through the Neuralwatt stream wrapper. The provider base URL is the origin root; openai-completions restores `/v1` before delegating, while anthropic-messages and the `typesafe` judge models rely on the root.
- The offline fallback catalog remains in `public-models.ts`; OMP refreshes it through the provider's `fetchDynamicModels`.
- Config moves to OMP paths: `~/.omp/agent/extensions/neuralwatt.json` and `.omp/extensions/neuralwatt.json`. Existing flat configs migrate automatically.
- Quota warnings observe the session model at turn boundaries because OMP exposes no extension model-select event.

The npm package name stays `@aliou/pi-neuralwatt`.
