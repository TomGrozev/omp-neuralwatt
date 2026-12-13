import type { UsageProvider } from "@oh-my-pi/pi-ai";
import { configuredApiBaseUrl } from "../../src/config/settings";
import { fetchQuotas } from "../../src/lib/neuralwatt-api";
import { buildNeuralwattUsageReport } from "../../src/usage-report";

/**
 * Feed `/v1/quota` to OMP as a normalized usage report. OMP surfaces it in
 * `/usage`, `omp usage`, the `usage` status-line segment, and credential
 * health, which otherwise only see the token-price dollar estimate.
 */
export function createNeuralwattUsageProvider(): UsageProvider {
  return {
    id: "neuralwatt",
    fetchUsage: async (params) => {
      const apiKey = params.credential.apiKey;
      if (!apiKey || apiKey === "-") return null;

      const result = await fetchQuotas(
        apiKey,
        configuredApiBaseUrl(),
        params.signal,
      );
      return result.success
        ? buildNeuralwattUsageReport(result.data.quotas)
        : null;
    },
  };
}
