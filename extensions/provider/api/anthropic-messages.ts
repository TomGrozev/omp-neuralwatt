import type { Effort, StreamOptions, ThinkingConfig } from "@oh-my-pi/pi-ai";
import { stream, streamSimple } from "@oh-my-pi/pi-ai";
import type { ProviderModelConfig } from "@oh-my-pi/pi-coding-agent";
import { NEURALWATT_REQUEST_HEADERS } from "../constants";
import {
  buildAnthropicThinkingLevelMap,
  type ThinkingLevelMap,
} from "../models/build";
import type { NeuralwattChatModel } from "../models/catalog";
import type { AnyStreamSimple } from "../stream-simple";
import type { NeuralwattApiHandler } from "./types";

type AnthropicMessagesBody = {
  thinking?: { type?: string };
  output_config?: { effort?: string };
  chat_template_kwargs?: Record<string, unknown>;
  [key: string]: unknown;
};

// Outside vLLM's effort enum (HTTP 400); both mean "reasoning off".
const EFFORT_OFF_VALUES: Record<string, true> = { none: true, minimal: true };

/** OMP effort order, least to most intensive. `off` is not an effort. */
const OMP_EFFORTS = [
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

function applyReasoningOff(body: AnthropicMessagesBody): AnthropicMessagesBody {
  delete body.thinking;
  delete body.output_config;
  body.chat_template_kwargs = {
    ...(body.chat_template_kwargs ?? {}),
    enable_thinking: false,
  };
  return body;
}

/**
 * vLLM's reasoning controls differ from first-party Anthropic: positive levels
 * go through `output_config.effort` (adaptive path) while
 * `thinking:{type:"disabled"}` is accepted but ignored, so off is expressed
 * through the chat-template kwarg instead.
 */
function makeReasoningInjector(
  upstream?: StreamOptions["onPayload"],
): NonNullable<StreamOptions["onPayload"]> {
  return async (payload, model) => {
    const next = await upstream?.(payload, model);
    const body = (next !== undefined ? next : payload) as AnthropicMessagesBody;

    if (body.thinking?.type === "disabled") {
      return applyReasoningOff(body);
    }

    const effort = body.output_config?.effort;
    if (effort && EFFORT_OFF_VALUES[effort]) {
      return applyReasoningOff(body);
    }

    return body;
  };
}

// The Anthropic SDK appends `/v1/messages` to the client base URL, and omp's
// judge client appends `/v1/systemone` to its model base URL, so both surfaces
// need the origin root. Shared with omp.ts so the two cannot drift.
export function toMessagesBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/v1\/?$/, "");
}

/**
 * OMP's adaptive thinking takes the model's served efforts plus their wire
 * aliases; `off` is not an effort and is carried by
 * `compat.disabledThinking` instead.
 */
function anthropicThinking(
  map: ThinkingLevelMap | undefined,
): ThinkingConfig | undefined {
  if (!map) return undefined;
  const efforts = OMP_EFFORTS.filter((level) => map[level] !== null);
  if (efforts.length === 0) return undefined;

  const effortMap: Partial<Record<Effort, string>> = {};
  for (const level of OMP_EFFORTS) {
    const wire = map[level];
    if (wire !== null) effortMap[level as unknown as Effort] = wire;
  }

  return {
    mode: "anthropic-adaptive",
    efforts: efforts as unknown as Effort[],
    effortMap,
  };
}

function stampAnthropicModels(
  models: NeuralwattChatModel[],
): ProviderModelConfig[] {
  return models.map((model) => {
    const { reasoningContract, thinkingLevelMap, ...compiled } = model;
    // No retained contract: the identity map is the alias-free special case.
    const map = model.reasoning
      ? reasoningContract
        ? buildAnthropicThinkingLevelMap(reasoningContract)
        : thinkingLevelMap
          ? { ...thinkingLevelMap }
          : undefined
      : undefined;
    const thinking = anthropicThinking(map);

    return {
      ...compiled,
      api: "anthropic-messages",
      headers: NEURALWATT_REQUEST_HEADERS,
      compat: {
        // vLLM accepts `thinking:{type:"disabled"}` but ignores it; the
        // payload injector rewrites it to the chat-template off switch.
        disabledThinking: "disabled" as const,
        disableStrictTools: true,
      },
      ...(thinking ? { thinking } : {}),
    };
  });
}

export function createAnthropicMessagesApi(options?: {
  streamSimple?: AnyStreamSimple;
}): NeuralwattApiHandler {
  const withReasoning = (options?: {
    onPayload?: StreamOptions["onPayload"];
  }) => ({
    ...options,
    onPayload: makeReasoningInjector(options?.onPayload),
  });

  return {
    stampModels: stampAnthropicModels,
    stream: (model, context, streamOptions) =>
      stream(model, context, withReasoning(streamOptions)),
    streamSimple: (model, context, simpleOptions) =>
      (options?.streamSimple ?? streamSimple)(
        model,
        context,
        withReasoning(simpleOptions),
      ),
  };
}
