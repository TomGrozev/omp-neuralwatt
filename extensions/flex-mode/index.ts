import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { loadSettings } from "../../src/config/settings";
import { registerFlexModeCommand } from "./command";
import { registerFlexModeToggle } from "./flex-mode";
import { registerFlexNudge } from "./nudge";

export default async function (pi: ExtensionAPI) {
  await loadSettings();
  registerFlexModeCommand(pi);
  registerFlexModeToggle(pi);
  registerFlexNudge(pi);
}
