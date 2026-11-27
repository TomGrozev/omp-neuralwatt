import type {
  Effort,
  OpenAICompat,
  StreamOptions,
  ThinkingConfig,
} from "@oh-my-pi/pi-ai";
import { stream, streamSimple } from "@oh-my-pi/pi-ai";
import type { ProviderModelConfig } from "@oh-my-pi/pi-coding-agent";
import { NEURALWATT_REQUEST_HEADERS } from "../constants";
import type { ThinkingLevelMap } from "../models/build";
import type { NeuralwattChatModel } from "../models/catalog";
import type { AnyStreamSimple } from "../stream-simple";
import type { NeuralwattApiHandler } from "./types";

type OpenAiCompletionsBody = {
  messages?: Array<Record<string, unknown>>;
  [key: string]: unknown;
};

/** OMP effort order, least to most intensive. `off` is not an effort. */
const OMP_EFFORTS = [
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

/**
 * OMP carries thinking capability on the model, not a pi level map. Only the
 * levels the model actually serves become efforts; `off` rides
 * `compat.reasoningDisableMode` instead.
 */
export function thinkingFromLevelMap(
  map: ThinkingLevelMap | undefined,
): ThinkingConfig | undefined {
  if (!map) return undefined;
  const efforts = OMP_EFFORTS.filter((level) => map[level] !== null);
  if (efforts.length === 0) return undefined;
  return { mode: "effort", efforts: efforts as unknown as Effort[] };
}

/**
 * Neuralwatt streams chain-of-thought in the `reasoning` field, and OMP's pi-ai
 * replays prior thinking under the field name it recorded from the stream,
 * also `reasoning`. The served chat templates only render `reasoning_content`
 * (verified against the Kimi K3 template), so replayed thinking never reaches
 * the model. Rename the replayed field on the wire. This is a move, not a
 * copy: sending an empty `reasoning_content` next to a populated `reasoning`
 * makes the gateway prefer the empty field and silently drops the replay.
 */
function makeReasoningReplayInjector(
  upstream?: StreamOptions["onPayload"],
): NonNullable<StreamOptions["onPayload"]> {
  return async (payload, model) => {
    const next = await upstream?.(payload, model);
    const body = (next !== undefined ? next : payload) as OpenAiCompletionsBody;
    const messages = body.messages;
    if (!Array.isArray(messages)) return body;

    return {
      ...body,
      messages: messages.map((message) => {
        if (message?.role !== "assistant" || !("reasoning" in message)) {
          return message;
        }
        const { reasoning, ...rest } = message;
        // A pre-set non-empty reasoning_content wins; drop the duplicate.
        return typeof rest.reasoning_content === "string" &&
          rest.reasoning_content.length > 0
          ? rest
          : { ...rest, reasoning_content: reasoning };
      }),
    };
  };
}

export function createOpenAiCompletionsApi(options?: {
  streamSimple?: AnyStreamSimple;
}): NeuralwattApiHandler {
  const withReasoningReplay = (options?: {
    onPayload?: StreamOptions["onPayload"];
  }) => ({
    ...options,
    onPayload: makeReasoningReplayInjector(options?.onPayload),
  });

  return {
    stampModels: (models: NeuralwattChatModel[]): ProviderModelConfig[] =>
      models.map((model) => {
        const {
          reasoningContract: _reasoningContract,
          thinkingLevelMap,
          ...compiled
        } = model;
        const thinking = thinkingFromLevelMap(thinkingLevelMap);
        // A model-specific override wins: Qwen turns reasoning off through
        // its chat-template kwargs, not `reasoning_effort`.
        const modelCompat = model.compat as OpenAICompat | undefined;
        const compat: OpenAICompat = {
          ...modelCompat,
          // Neuralwatt's chat templates rebuild prior thinking from the
          // replayed field; the payload injector renames it to
          // `reasoning_content` on the wire.
          replayReasoningContent: true,
          ...(thinkingLevelMap?.off === "none" &&
          modelCompat?.reasoningDisableMode === undefined
            ? { reasoningDisableMode: "none-effort" as const }
            : {}),
        };

        return {
          ...compiled,
          api: "openai-completions",
          headers: NEURALWATT_REQUEST_HEADERS,
          compat,
          ...(thinking ? { thinking } : {}),
        };
      }),
    stream: (model, context, streamOptions) =>
      stream(model, context, withReasoningReplay(streamOptions)),
    streamSimple: (model, context, simpleOptions) =>
      (options?.streamSimple ?? streamSimple)(
        model,
        context,
        withReasoningReplay(simpleOptions),
      ),
  };
}
