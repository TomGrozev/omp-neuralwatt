import type {
  Api,
  AssistantMessageEventStream,
  Context,
  Model,
  SimpleStreamOptions,
  StreamOptions,
} from "@oh-my-pi/pi-ai";
import type { ProviderModelConfig } from "@oh-my-pi/pi-coding-agent";
import type { NeuralwattChatModel } from "../models/catalog";

/** One Neuralwatt API surface: model stamping plus chat submission plumbing. */
export interface NeuralwattApiHandler {
  stampModels(models: NeuralwattChatModel[]): ProviderModelConfig[];
  stream(
    model: Model<Api>,
    context: Context,
    options?: StreamOptions,
  ): AssistantMessageEventStream;
  streamSimple(
    model: Model<Api>,
    context: Context,
    options?: SimpleStreamOptions,
  ): AssistantMessageEventStream;
}
