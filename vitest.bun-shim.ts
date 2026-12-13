// Stand-ins for the Bun runtime built-ins that `@oh-my-pi/pi-utils` imports at
// module scope (`import { YAML } from "bun"`). Tests never exercise YAML
// frontmatter or the timer plugin, so these only need to exist.
export const YAML = {
  parse: (_input: string): unknown => ({}),
};

export const plugin = (_config: unknown): void => {};
