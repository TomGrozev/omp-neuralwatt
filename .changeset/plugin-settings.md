---
"omp-neuralwatt": minor
---

Move configuration onto OMP's plugin settings: declare the schema in `package.json` under `omp.settings` and read it with `getPluginSettings`, so `/settings` → Plugins and `omp plugin config` edit it and project overrides live in `.omp/plugin-overrides.json`. The `/neuralwatt:settings` command, the custom config loader with its migrations and `neuralwatt.json` files, and the extension self-registration events are removed.
