import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { notifyFlexModeResult, toggleFlexMode } from "./flex-mode";

export function registerFlexModeCommand(pi: ExtensionAPI): void {
  pi.registerCommand("neuralwatt:flex", {
    description: "Toggle the Neuralwatt flex variant of the current model",
    handler: async (_args, ctx) => {
      const result = await toggleFlexMode(pi, ctx);
      notifyFlexModeResult(ctx, result);
    },
  });
}
