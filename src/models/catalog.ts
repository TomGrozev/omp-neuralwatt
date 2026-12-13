import type { OpenAICompat } from "@oh-my-pi/pi-ai";
import type { NeuralwattApiModel } from "../types/models-api";
import {
  buildThinkingLevelMap,
  NEURALWATT_SYSTEM_ONE_API,
  type NeuralwattClassifierModel,
  type NeuralwattCompiledModel,
  resolveMaxTokens,
} from "./build";
import { NEURALWATT_CLASSIFIERS, NEURALWATT_MODELS } from "./public-models";

export type NeuralwattChatModel = NeuralwattCompiledModel;

export type NeuralwattModel = NeuralwattChatModel | NeuralwattClassifierModel;

/**
 * Port for fetching `/v1/models`; kept beside the catalog builder it feeds so
 * `omp.ts` can type its dynamic-model fetcher without depending on the refresh
 * layer OMP now owns.
 */
export type FetchNeuralwattApiModels = (
  apiKey: string | undefined,
  signal?: AbortSignal,
) => Promise<readonly NeuralwattApiModel[]>;

export function isNeuralwattClassifierModel(
  model: NeuralwattModel,
): model is NeuralwattClassifierModel {
  return "type" in model && model.type === "classifier";
}

export function partitionNeuralwattModels(models: readonly NeuralwattModel[]): {
  chat: NeuralwattChatModel[];
  classifiers: NeuralwattClassifierModel[];
} {
  const chat: NeuralwattChatModel[] = [];
  const classifiers: NeuralwattClassifierModel[] = [];
  for (const model of models) {
    if (isNeuralwattClassifierModel(model)) {
      classifiers.push(model);
    } else {
      chat.push(model);
    }
  }
  return { chat, classifiers };
}

// Chat-template thinking: the API exposes a `reasoning` block, but the
// underlying mechanism is chat_template_kwargs, so the OpenAI-compatible
// transport needs the mapping (and the `enable_thinking` toggle).
const COMPAT_OVERRIDES: Partial<Record<string, OpenAICompat>> = {
  "Qwen/Qwen3.8-27B-FP8": {
    thinkingFormat: "qwen-chat-template",
    reasoningDisableMode: "qwen-template-false",
  },
};

function apiModelToClassifierModel(
  model: NeuralwattApiModel,
): NeuralwattClassifierModel {
  const meta = model.metadata;
  if (!meta)
    throw new Error(
      `Neuralwatt API returned model "${model.id}" without metadata`,
    );

  return {
    type: "classifier",
    api: NEURALWATT_SYSTEM_ONE_API,
    id: model.id,
    name: meta.display_name ?? model.id,
    input: meta.capabilities.vision
      ? (["text", "image"] as const)
      : (["text"] as const),
    cost: {
      input: meta.pricing.input_per_million,
      output: meta.pricing.output_per_million,
      cacheRead: meta.pricing.cached_input_per_million ?? 0,
      cacheWrite: meta.pricing.cached_output_per_million ?? 0,
    },
    contextWindow: model.max_model_len,
    maxTokens: model.max_model_len,
  };
}

function apiModelToProviderModel(
  model: NeuralwattApiModel,
): NeuralwattChatModel {
  const meta = model.metadata;
  if (!meta)
    throw new Error(
      `Neuralwatt API returned model "${model.id}" without metadata`,
    );

  const reasoning = meta.capabilities.reasoning;

  const compat: OpenAICompat = {
    supportsDeveloperRole: meta.capabilities.developer_role,
    maxTokensField: "max_tokens",
    ...COMPAT_OVERRIDES[model.id],
  };

  const contextWindow = model.max_model_len;

  const result: NeuralwattChatModel = {
    id: model.id,
    name: meta.display_name ?? model.id,
    reasoning,
    input: meta.capabilities.vision
      ? (["text", "image"] as const)
      : (["text"] as const),
    cost: {
      input: meta.pricing.input_per_million,
      output: meta.pricing.output_per_million,
      cacheRead: meta.pricing.cached_input_per_million ?? 0,
      cacheWrite: meta.pricing.cached_output_per_million ?? 0,
    },
    contextWindow,
    maxTokens: resolveMaxTokens(meta.limits.max_output_tokens, contextWindow),
    compat,
  };

  if (reasoning) {
    result.thinkingLevelMap = buildThinkingLevelMap(meta.reasoning);
    // Kept for anthropic-messages stamping, which resolves levels through
    // `effort_aliases`.
    result.reasoningContract = meta.reasoning;
  }

  return result;
}

export function buildNeuralwattProviderModels(): NeuralwattModel[] {
  return [
    ...NEURALWATT_MODELS.map((model) => ({ ...model })),
    ...NEURALWATT_CLASSIFIERS.map((model) => ({ ...model })),
  ];
}

/** Tasks the chat and classifier surfaces serve; others are dropped. */
const SERVED_TASKS = ["chat", "completions", "decision"] as const;

export function isServedApiModel(
  model: NeuralwattApiModel,
): model is NeuralwattApiModel & {
  metadata: NonNullable<NeuralwattApiModel["metadata"]>;
} {
  const meta = model.metadata;
  return (
    Boolean(meta) &&
    !meta?.deprecated &&
    !meta?.pricing.pricing_tbd &&
    (!meta?.capabilities.task ||
      (SERVED_TASKS as readonly string[]).includes(meta.capabilities.task))
  );
}

export function buildNeuralwattProviderModelsFromApi(
  apiModels: readonly NeuralwattApiModel[],
): NeuralwattModel[] {
  const models = apiModels
    .filter(isServedApiModel)
    .map((m) =>
      m.metadata.capabilities.task === "decision"
        ? apiModelToClassifierModel(m)
        : apiModelToProviderModel(m),
    );
  return models;
}
