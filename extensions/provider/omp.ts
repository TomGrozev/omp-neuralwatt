// OMP (https://omp.sh) provider registration.
//
// OMP's `pi.registerProvider(name, config)` takes a ProviderConfig, and it
// reserves built-in api names when a custom `streamSimple` is supplied
// (api-registry `assertCustomApiName`). The wrapped Neuralwatt stream therefore
// registers under a provider-scoped api id, and the provider's models carry
// that id for OMP's dispatch (`stream.ts` `getCustomApi(model.api)`); the
// stream delegates to OMP's own built-in stream via the model's real api.
// Stamping and the per-api payload injectors come from `createApiHandler`, so
// the anthropic origin-root baseUrl, compat flags and reasoning controls cannot
// drift.
import type { OAuthLoginCallbacks } from "@oh-my-pi/pi-ai";
import { streamSimple as ompStreamSimple } from "@oh-my-pi/pi-ai";
import type {
  ExtensionAPI,
  ProviderConfig,
  ProviderModelConfig,
} from "@oh-my-pi/pi-coding-agent";
import { toMessagesBaseUrl } from "../../src/api/anthropic-messages";
import type { NeuralwattApi } from "../../src/config";
import {
  NEURALWATT_API_KEY_ENV,
  NEURALWATT_PROVIDER_ID,
  NEURALWATT_REQUEST_HEADERS,
} from "../../src/constants";
import { fetchNeuralwattModels } from "../../src/lib/neuralwatt-api";
import {
  buildNeuralwattProviderModelsFromApi,
  type FetchNeuralwattApiModels,
  type NeuralwattModel,
  partitionNeuralwattModels,
} from "../../src/models/catalog";
import { createApiHandler } from "../../src/provider";
import {
  type AnyStreamSimple,
  type NeuralwattStreamCallbacks,
  wrapNeuralwattStreamSimple,
} from "../../src/stream-simple";
import { createNeuralwattUsageProvider } from "./usage";

export interface RegisterOmpProviderOptions {
  staticModels: NeuralwattModel[];
  api: NeuralwattApi;
  apiBaseUrl: string;
  fetchApiModels: FetchNeuralwattApiModels;
  streamCallbacks: NeuralwattStreamCallbacks;
}

/**
 * Register Neuralwatt on OMP. Static catalog models are the offline fallback;
 * `fetchDynamicModels` refreshes them from the `/v1/models` endpoint.
 */
export function registerNeuralwattProviderForOmp(
  pi: ExtensionAPI,
  options: RegisterOmpProviderOptions,
): void {
  const { staticModels, api, apiBaseUrl, fetchApiModels, streamCallbacks } =
    options;
  const customApi = `${NEURALWATT_PROVIDER_ID}-${api}`;

  // OMP's model materializer (`resolveProviderBaseUrl`) overwrites every
  // model's own baseUrl with the provider-level one, and a runtime
  // `registerProvider` call cannot exempt apis via `baseUrlApis`. The provider
  // baseUrl is therefore the origin root, which suits the `typesafe` judge
  // (`<origin>/v1/systemone`) and the anthropic SDK (`<origin>/v1/messages`);
  // the openai-completions surface, whose SDK appends `/chat/completions`, gets
  // its `/v1` root back here before delegating.
  const originRoot = toMessagesBaseUrl(apiBaseUrl);

  // OMP dispatches our custom api inside its own per-provider in-flight
  // limiter (`withProviderInFlightLimit`, keyed by model.provider). Delegating
  // to OMP's top-level streamSimple would acquire a second slot under the same
  // provider while the outer one is held: deadlock at a limit of 1, halved
  // concurrency otherwise. An empty maxInFlightRequests map makes the inner
  // `resolveProviderInFlightLimit` read `{}` and skip the limiter.
  const streamViaOmp: AnyStreamSimple = (model, context, simpleOptions) =>
    ompStreamSimple(
      {
        ...model,
        api,
        baseUrl: api === "anthropic-messages" ? originRoot : apiBaseUrl,
      },
      context,
      { ...simpleOptions, maxInFlightRequests: {} },
    );

  const streamWithQuotas = wrapNeuralwattStreamSimple(
    streamViaOmp,
    streamCallbacks,
  );

  // Stamping applies the api-specific compat/thinking surface; streamSimple
  // applies the reasoning payload injector, then delegates to OMP's stream.
  const handler = createApiHandler(api, {
    openAiStreamSimple: streamWithQuotas,
    messagesStreamSimple: streamWithQuotas,
  });

  // Re-tag the stamped chat models with the provider-scoped api id so OMP
  // routes them back through this extension's custom api. Decision models
  // become OMP `judge` models on OMP's native `typesafe` api, which posts the
  // same `{ model, state, questions }` body to `${baseUrl}/v1/systemone`; it
  // appends `/v1` itself, so the baseUrl is the origin root.
  const stampModels = (models: NeuralwattModel[]): ProviderModelConfig[] => {
    const { chat, classifiers } = partitionNeuralwattModels(models);
    return [
      ...handler
        .stampModels(chat)
        .map((model) => ({ ...model, api: customApi })),
      ...classifiers.map(({ type: _type, ...model }) => ({
        ...model,
        api: "typesafe",
        kind: "judge" as const,
        reasoning: false,
        maxTokens: model.contextWindow,
      })),
    ];
  };

  const config: ProviderConfig = {
    // The origin root, not `/v1`: OMP forces this onto every model (see above),
    // and the judge's `<origin>/v1/systemone` and anthropic's
    // `<origin>/v1/messages` line up against the root, not `/v1`.
    baseUrl: originRoot,
    api: customApi,
    apiKey: NEURALWATT_API_KEY_ENV,
    headers: NEURALWATT_REQUEST_HEADERS,
    models: stampModels(staticModels),
    usage: createNeuralwattUsageProvider(),
    streamSimple: handler.streamSimple,
    // Wires `omp login neuralwatt` / the in-session `/login` picker. OMP
    // registers this as an OAuth provider with `id = NEURALWATT_PROVIDER_ID`
    // and persists the returned string through `storeLoginApiKey`, so requests
    // then resolve the stored key before falling back to NEURALWATT_API_KEY
    // (OMP treats a provider's `apiKey` as a fallback once `oauth` is set).
    oauth: {
      name: "Neuralwatt",
      login: async (callbacks: OAuthLoginCallbacks) => {
        const rawKey = await callbacks.onPrompt({
          message:
            "Paste your Neuralwatt API key (https://portal.neuralwatt.com)",
          placeholder: "sk-...",
        });
        const key = rawKey.trim();
        if (!key) throw new Error("No Neuralwatt API key provided");

        // `/v1/models` is public but answers 401/403 for an unrecognised
        // Bearer key, so a successful catalog fetch doubles as a credential
        // probe for the paste without spending a completion.
        const models = await fetchNeuralwattModels(key, apiBaseUrl);
        if (!models.success) {
          throw new Error("Invalid Neuralwatt API key");
        }
        return key;
      },
    },
    fetchDynamicModels: async (apiKey: string | undefined) => {
      // OMP resolves `apiKey: NEURALWATT_API_KEY` to the literal env-var name
      // when the variable is unset; treat that as anonymous (public catalog).
      const key = apiKey === NEURALWATT_API_KEY_ENV ? undefined : apiKey;
      const live = await fetchApiModels(key);
      return stampModels(buildNeuralwattProviderModelsFromApi(live));
    },
  };

  pi.registerProvider(NEURALWATT_PROVIDER_ID, config);
}
