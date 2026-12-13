import type {
  AssistantMessage,
  Context,
  Model,
  OpenAICompat,
  SimpleStreamOptions,
} from "@oh-my-pi/pi-ai";
import { createAssistantMessageEventStream } from "@oh-my-pi/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NEURALWATT_REQUEST_HEADERS } from "../constants";
import type { NeuralwattChatModel } from "../models/catalog";
import { NEURALWATT_MODELS } from "../models/public-models";
import type { AnyStreamSimple } from "../stream-simple";
import { createOpenAiCompletionsApi } from "./openai-completions";

const canonicalModel: NeuralwattChatModel = {
  id: "nw/static",
  name: "nw/static",
  reasoning: false,
  input: ["text"],
  cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128_000,
  maxTokens: 16_384,
};

const reasoningModel: NeuralwattChatModel = {
  ...canonicalModel,
  id: "nw/reasoning",
  reasoning: true,
  thinkingLevelMap: {
    off: "none",
    minimal: null,
    low: "low",
    medium: null,
    high: "high",
    xhigh: null,
    max: "max",
  },
  reasoningContract: {
    supported_efforts: ["max", "high", "low", "none"],
    mandatory: false,
  },
};

describe("stamping", () => {
  const stamped = createOpenAiCompletionsApi().stampModels([
    canonicalModel,
    reasoningModel,
  ]);

  it("stamps api and headers, dropping internal reasoning metadata", () => {
    for (const model of stamped) {
      expect(model.api).toBe("openai-completions");
      expect(model.headers).toEqual(NEURALWATT_REQUEST_HEADERS);
      expect("reasoningContract" in model).toBe(false);
      expect("thinkingLevelMap" in model).toBe(false);
    }
  });

  it("derives OMP thinking in least-to-most effort order", () => {
    expect(stamped[0].thinking).toBeUndefined();
    expect(stamped[1].thinking).toEqual({
      mode: "effort",
      efforts: ["low", "high", "max"],
    });
  });

  it("encodes reasoning off as none-effort when the model allows it", () => {
    const withOff = stamped[1]?.compat as OpenAICompat | undefined;
    const withoutOff = stamped[0]?.compat as OpenAICompat | undefined;
    expect(withOff?.reasoningDisableMode).toBe("none-effort");
    // No off entry: OMP's default disable mode stays untouched.
    expect(withoutOff?.reasoningDisableMode).toBeUndefined();
  });

  it("keeps a model-specific disable override", () => {
    const [model] = createOpenAiCompletionsApi().stampModels([
      {
        ...reasoningModel,
        compat: {
          supportsDeveloperRole: false,
          maxTokensField: "max_tokens",
          thinkingFormat: "qwen-chat-template",
          reasoningDisableMode: "qwen-template-false",
        },
      },
    ]);
    const compat = model?.compat as OpenAICompat | undefined;
    expect(compat?.thinkingFormat).toBe("qwen-chat-template");
    expect(compat?.reasoningDisableMode).toBe("qwen-template-false");
  });
});

function captureStreamSimpleCall(options?: SimpleStreamOptions) {
  const fake = vi.fn<AnyStreamSimple>(() =>
    createAssistantMessageEventStream(),
  );
  createOpenAiCompletionsApi({ streamSimple: fake }).streamSimple(
    { id: "nw/reasoning" } as Model<Api>,
    { messages: [] },
    options,
  );
  const captured = fake.mock.calls[0]?.[2]?.onPayload;
  if (!captured) throw new Error("expected a chained onPayload");
  return (body: unknown) =>
    Promise.resolve(captured(body, fake.mock.calls[0]?.[0]));
}

type Api = Model["api"];

interface TestBody {
  messages?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

describe("reasoning replay injector", () => {
  it("renames replayed `reasoning` to `reasoning_content` on assistant messages", async () => {
    const payload = await captureStreamSimpleCall()({
      messages: [
        { role: "user", content: "hi" },
        { role: "assistant", content: "ok", reasoning: "thinking text" },
        { role: "user", content: "done" },
      ],
    });
    const result = payload as TestBody;
    expect(result.messages?.[1]).toEqual({
      role: "assistant",
      content: "ok",
      reasoning_content: "thinking text",
    });
    expect("reasoning" in (result.messages?.[1] ?? {})).toBe(false);
  });

  it("moves the field instead of copying it, so an empty reasoning_content never shadows the replay", async () => {
    const payload = await captureStreamSimpleCall()({
      messages: [{ role: "assistant", content: "ok", reasoning: "t" }],
    });
    const result = payload as TestBody;
    expect(result.messages?.[0]).toEqual({
      role: "assistant",
      content: "ok",
      reasoning_content: "t",
    });
    expect(Object.keys(result.messages?.[0] ?? {}).sort()).toEqual([
      "content",
      "reasoning_content",
      "role",
    ]);
  });

  it("keeps an existing non-empty reasoning_content and drops the duplicate", async () => {
    const payload = await captureStreamSimpleCall()({
      messages: [
        {
          role: "assistant",
          content: "ok",
          reasoning: "stale",
          reasoning_content: "kept",
        },
      ],
    });
    const result = payload as TestBody;
    expect(result.messages?.[0]).toEqual({
      role: "assistant",
      content: "ok",
      reasoning_content: "kept",
    });
  });

  it("leaves non-assistant messages and other fields untouched", async () => {
    const body = {
      model: "nw/reasoning",
      messages: [
        { role: "user", content: "hi" },
        {
          role: "assistant",
          tool_calls: [{ id: "call_1" }],
          reasoning: "planned",
        },
        { role: "tool", content: "result", tool_call_id: "call_1" },
      ],
    };
    const payload = await captureStreamSimpleCall()(body);
    const result = payload as TestBody;
    expect(result.model).toBe("nw/reasoning");
    expect(result.messages?.[0]).toEqual({ role: "user", content: "hi" });
    expect(result.messages?.[1]).toEqual({
      role: "assistant",
      tool_calls: [{ id: "call_1" }],
      reasoning_content: "planned",
    });
    expect(result.messages?.[2]).toEqual({
      role: "tool",
      content: "result",
      tool_call_id: "call_1",
    });
  });

  it("passes through bodies without a messages array", async () => {
    const body = { model: "nw/reasoning" };
    const payload = await captureStreamSimpleCall()(body);
    const result = payload as TestBody;
    expect(result).toBe(body);
  });

  it("chains a caller onPayload and renames on its replacement", async () => {
    const upstream = vi.fn(async () => ({
      messages: [{ role: "assistant", content: "ok", reasoning: "t" }],
    }));
    const call = captureStreamSimpleCall({ onPayload: upstream });
    const payload = await call({ model: "x" });
    const result = payload as TestBody;
    expect(upstream).toHaveBeenCalledOnce();
    expect(result.messages?.[0]).toEqual({
      role: "assistant",
      content: "ok",
      reasoning_content: "t",
    });
  });
});

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function makeSseResponse(events: string[]): Response {
  const body = `${events.map((event) => `data: ${event}\n`).join("\n")}\ndata: [DONE]\n\n`;
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

// End-to-end through OMP's real openai-completions replay path: the prior
// assistant turn carries a thinking block with the `reasoning` signature OMP
// recorded from the K3 stream (only fetch is fake).
describe("end-to-end replay through OMP", () => {
  it("sends prior thinking as reasoning_content and no reasoning key", async () => {
    const k3 = NEURALWATT_MODELS.find((model) => model.id === "kimi-k3.1-pro");
    if (!k3) throw new Error("kimi-k3.1-pro missing from the fallback catalog");
    const [model] = createOpenAiCompletionsApi().stampModels([k3]);

    const turn1: AssistantMessage = {
      role: "assistant",
      api: model.api as Api,
      provider: "neuralwatt",
      model: model.id,
      stopReason: "stop",
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          total: 0,
        },
      },
      content: [
        {
          type: "thinking",
          thinking: "The user asks me to think briefly then reply with ok.",
          thinkingSignature: "reasoning",
        },
        { type: "text", text: "ok" },
      ],
      timestamp: 1,
    };

    const context: Context = {
      messages: [
        {
          role: "user",
          content: "Think briefly, then reply with the single word ok.",
          timestamp: 0,
        },
        turn1,
        {
          role: "user",
          content: "Reply with the single word done.",
          timestamp: 2,
        },
      ],
    };

    let capturedBody: Record<string, unknown> | undefined;
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, init?: RequestInit) => {
        capturedBody = JSON.parse(String(init?.body));
        return makeSseResponse([
          JSON.stringify({
            id: "chatcmpl-x",
            object: "chat.completion.chunk",
            created: 1,
            model: model.id,
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: "done" },
                finish_reason: null,
              },
            ],
          }),
          JSON.stringify({
            id: "chatcmpl-x",
            object: "chat.completion.chunk",
            created: 1,
            model: model.id,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            usage: {
              prompt_tokens: 10,
              completion_tokens: 1,
              total_tokens: 11,
            },
          }),
        ]);
      },
    );
    globalThis.fetch = fetchMock as never;

    // The stamped model carries the api, but the replay path needs the
    // provider/baseUrl the host materializes. Use the real fallback values.
    const stream = createOpenAiCompletionsApi().streamSimple(
      {
        ...model,
        provider: "neuralwatt",
        baseUrl: "https://api.neuralwatt.com/v1",
        identity: { class: "unknown" },
      } as Model<Api>,
      context,
      { apiKey: "test-key", reasoning: "high" as never },
    );
    await stream.result();

    expect(fetchMock).toHaveBeenCalledOnce();
    const messages = capturedBody?.messages as Array<Record<string, unknown>>;
    const replay = messages[1];
    expect(replay.reasoning_content).toBe(
      "The user asks me to think briefly then reply with ok.",
    );
    expect("reasoning" in (replay ?? {})).toBe(false);
  });
});
