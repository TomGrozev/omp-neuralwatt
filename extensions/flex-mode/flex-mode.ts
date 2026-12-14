import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import {
  NEURALWATT_FLEX_TOGGLE_EVENT,
  type NeuralwattFlexTogglePayload,
} from "../../src/events";

const FLEX_MODEL_SUFFIX = "-flex";

export type FlexModeResult =
  | { status: "toggled"; enabled: boolean }
  | { status: "unresolved-model" }
  | {
      status: "missing-variant";
      modelName: string;
      variant: "standard" | "flex";
    }
  | { status: "switch-failed" };

export function isFlexModelId(modelId: string): boolean {
  return modelId.endsWith(FLEX_MODEL_SUFFIX);
}

export function flexVariantId(modelId: string, enabled?: boolean): string {
  const turnOn = enabled ?? !isFlexModelId(modelId);
  if (turnOn) {
    return isFlexModelId(modelId) ? modelId : `${modelId}${FLEX_MODEL_SUFFIX}`;
  }
  return isFlexModelId(modelId)
    ? modelId.slice(0, -FLEX_MODEL_SUFFIX.length)
    : modelId;
}

export function registerFlexModeToggle(pi: ExtensionAPI): void {
  let unsubscribe: (() => void) | undefined;

  // The toggle arrives on the shared event bus, so it must only touch a
  // session-scoped ctx: the host invalidates session-bound ctx after session
  // replacement (newSession/fork/switchSession/reload). Subscribe in
  // session_start with the fresh ctx in the closure and unsubscribe in
  // session_shutdown, before that ctx can go stale.
  pi.on("session_start", (_event, ctx) => {
    unsubscribe?.();
    unsubscribe = pi.events.on(
      NEURALWATT_FLEX_TOGGLE_EVENT,
      async (data: unknown) => {
        const { enabled, respond } = data as NeuralwattFlexTogglePayload;
        const model = ctx.model;
        if (!model) {
          respond?.({ enabled: false });
          return;
        }

        const turnOn = enabled ?? !isFlexModelId(model.id);
        const target = ctx.modelRegistry.find(
          model.provider,
          flexVariantId(model.id, turnOn),
        );
        if (!target || target.id === model.id) {
          respond?.({ enabled: isFlexModelId(model.id) });
          return;
        }

        const switched = await pi.setModel(target);
        if (!switched) return;
        respond?.({ enabled: turnOn });
      },
    );
  });

  pi.on("session_shutdown", () => {
    unsubscribe?.();
    unsubscribe = undefined;
  });
}

export function notifyFlexModeResult(
  ctx: ExtensionContext,
  result: FlexModeResult,
): void {
  switch (result.status) {
    case "toggled":
      ctx.ui.notify(
        `Neuralwatt: flex mode ${result.enabled ? "enabled" : "disabled"}`,
        "info",
      );
      return;
    case "unresolved-model":
      ctx.ui.notify("Neuralwatt: flex mode requires a selected model", "error");
      return;
    case "missing-variant":
      ctx.ui.notify(
        `Neuralwatt: ${result.variant} variant is unavailable for ${result.modelName}`,
        "error",
      );
      return;
    case "switch-failed":
      ctx.ui.notify("Neuralwatt: could not switch models", "error");
  }
}

export async function toggleFlexMode(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
): Promise<FlexModeResult> {
  const model = ctx.model;
  if (!model) return { status: "unresolved-model" };

  const target = ctx.modelRegistry.find(
    model.provider,
    flexVariantId(model.id),
  );
  if (!target) {
    return {
      status: "missing-variant",
      modelName: model.name,
      variant: isFlexModelId(model.id) ? "standard" : "flex",
    };
  }

  const switched = await pi.setModel(target);
  if (!switched) return { status: "switch-failed" };
  return { status: "toggled", enabled: isFlexModelId(target.id) };
}
