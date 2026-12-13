import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import {
  NEURALWATT_EXTENSIONS_REGISTER_EVENT,
  NEURALWATT_EXTENSIONS_REQUEST_EVENT,
} from "../../src/events";
import { configLoader } from "../_shared/config";
import { registerQuotasCommand } from "./command";

export default async function (pi: ExtensionAPI) {
  await configLoader.load();

  const config = configLoader.getConfig();

  if (config.quotaCommand.enabled) {
    registerQuotasCommand(pi);
  }

  pi.events.on(NEURALWATT_EXTENSIONS_REQUEST_EVENT, () => {
    pi.events.emit(NEURALWATT_EXTENSIONS_REGISTER_EVENT, {
      feature: "quotaCommand",
    });
  });
}
