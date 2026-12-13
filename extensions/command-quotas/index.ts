import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { currentSettings, loadSettings } from "../../src/config/settings";
import { registerQuotasCommand } from "./command";

export default async function (pi: ExtensionAPI) {
  await loadSettings();

  if (currentSettings().quotaCommand.enabled) {
    registerQuotasCommand(pi);
  }
}
