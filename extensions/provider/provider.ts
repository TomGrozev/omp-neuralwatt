import type { NeuralwattApi } from "../../src/config";
import { createAnthropicMessagesApi } from "./api/anthropic-messages";
import { createOpenAiCompletionsApi } from "./api/openai-completions";
import type { NeuralwattApiHandler } from "./api/types";
import {
  NEURALWATT_API_KEY_ENV,
  NEURALWATT_BASE_URL,
  NEURALWATT_PROVIDER_ID,
} from "./constants";
import type { AnyStreamSimple } from "./stream-simple";

export { NEURALWATT_API_KEY_ENV, NEURALWATT_BASE_URL, NEURALWATT_PROVIDER_ID };

export interface NeuralwattProviderOptions {
  openAiStreamSimple?: AnyStreamSimple;
  messagesStreamSimple?: AnyStreamSimple;
}

/** Shared with omp.ts so hosted stamping and payload injection cannot drift. */
export function createApiHandler(
  api: NeuralwattApi,
  options?: NeuralwattProviderOptions,
): NeuralwattApiHandler {
  if (api === "anthropic-messages") {
    return createAnthropicMessagesApi({
      streamSimple: options?.messagesStreamSimple,
    });
  }
  return createOpenAiCompletionsApi({
    streamSimple: options?.openAiStreamSimple,
  });
}
