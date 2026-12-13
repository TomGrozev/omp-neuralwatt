// `bun:sqlite` stand-in: `@oh-my-pi/pi-utils` imports it at module scope for
// the shared credential store. Tests never open a database.
export class Database {
  close(): void {}
  query(_sql: string): unknown {
    return {};
  }
}
