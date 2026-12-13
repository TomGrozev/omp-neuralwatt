// `bun:ffi` stand-in: `@oh-my-pi/pi-utils` imports it at module scope for the
// terminal output guard. Tests never dlopen, so the symbols are stubs.
export const FFIType = {
  cstring: "cstring",
  ptr: "ptr",
  void: "void",
  u32: "u32",
  i32: "i32",
} as const;

export function dlopen(
  _path: string,
  _symbols: Record<string, unknown>,
): {
  symbols: Record<string, unknown>;
  close: () => void;
} {
  return { symbols: {}, close: () => {} };
}

export const ptr = (value: unknown): unknown => value;
