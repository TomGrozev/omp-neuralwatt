import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { configLoader } from "../_shared/config";
import { registerFlexModeCommand } from "./command";
import { registerFlexModeToggle } from "./flex-mode";

export default async function (pi: ExtensionAPI) {
  await configLoader.load();

  registerFlexModeCommand(pi);
  registerFlexModeToggle(pi);
}
