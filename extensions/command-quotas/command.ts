import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { configuredApiBaseUrl } from "../../src/config/settings";
import { fetchQuotas } from "../../src/lib/neuralwatt-api";
import { getNeuralwattApiKey } from "../_shared/auth";
import { QuotasComponent } from "./components/quotas-display";
import { recordFreeEnergyDay } from "./free-energy-history";

export function registerQuotasCommand(pi: ExtensionAPI): void {
  pi.registerCommand("neuralwatt:quota", {
    description: "Display Neuralwatt API usage and quota",
    handler: async (_args, ctx) => {
      const apiKey = await getNeuralwattApiKey(ctx.modelRegistry);
      if (!apiKey) {
        ctx.ui.notify(
          "Neuralwatt quota requires an API key. Run `omp login neuralwatt` or set the NEURALWATT_API_KEY environment variable.",
          "warning",
        );
        return;
      }
      const key: string = apiKey;

      const result = await ctx.ui.custom<null>((ui, theme, _kb, done) => {
        const controller = new AbortController();
        const component = new QuotasComponent(
          theme,
          () => ui.requestRender(),
          () => {
            controller.abort();
            done(null);
          },
          () => {
            component.setState({ type: "loading" });
            ui.requestRender();
            void loadQuotas();
          },
        );

        async function loadQuotas(): Promise<void> {
          const fetchResult = await fetchQuotas(
            key,
            configuredApiBaseUrl(),
            controller.signal,
          );
          if (fetchResult.success) {
            recordFreeEnergyDay(fetchResult.data.quotas);
            component.setState({
              type: "loaded",
              quotas: fetchResult.data.quotas,
            });
          } else {
            component.setState({
              type: "error",
              message: fetchResult.error.message,
            });
          }
          ui.requestRender();
        }

        void loadQuotas();

        return {
          render: (width: number) => component.render(width),
          handleInput: (data: string) => component.handleInput(data),
          dispose: () => {
            controller.abort();
            component.dispose();
          },
        };
      });

      // Non-interactive fallback (RPC, print, JSON modes)
      if (result === undefined) {
        const fetchResult = await fetchQuotas(key, configuredApiBaseUrl());
        if (!fetchResult.success) {
          ctx.ui.notify(
            JSON.stringify({ error: fetchResult.error.message }),
            "error",
          );
          return;
        }
        ctx.ui.notify(JSON.stringify(fetchResult.data.quotas), "info");
      }
    },
  });
}
