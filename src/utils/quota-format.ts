export function formatUsd(value: number): string {
  if (value < 0.01 && value > 0) return `<$0.01`;
  return `$${value.toFixed(2)}`;
}

export function formatKwh(value: number): string {
  if (value < 0.001) return `${(value * 1_000_000).toFixed(0)} Wh`;
  if (value < 1) return `${(value * 1_000).toFixed(1)} Wh`;
  return `${value.toFixed(2)} kWh`;
}
