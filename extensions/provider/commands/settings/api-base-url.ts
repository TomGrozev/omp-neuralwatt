export function normalizeApiBaseUrlInput(value: string): string {
  return value.trim().replace(/\/+$/u, "");
}

export async function checkApiBase(
  base: string,
  timeoutMs = 8_000,
): Promise<string | null> {
  try {
    const response = await fetch(`${base}/models`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok ? null : `HTTP ${response.status} from ${base}/models`;
  } catch (error) {
    return error instanceof Error && error.name === "TimeoutError"
      ? `Timed out reaching ${base}/models`
      : `Could not reach ${base}/models`;
  }
}
