import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { registerFlexModeCommand } from "./command";
import { registerFlexModeToggle } from "./flex-mode";

export default async function (pi: ExtensionAPI) {
  registerFlexModeCommand(pi);
  registerFlexModeToggle(pi);
}
