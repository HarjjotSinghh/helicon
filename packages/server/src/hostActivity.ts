import type { CommandConnection } from "@helicon/daemon";

/** Watches a host's connection, to tell when nothing has been asked of the host for a while. */
export class HostActivity {
  readonly connection: CommandConnection;
  private pending = 0;
  private lastAt = Date.now();

  constructor(inner: CommandConnection) {
    this.connection = {
      command: (method, params) => this.during(() => inner.command(method, params)),
      ...(inner.request ? { request: (method: string, params?: Record<string, unknown>) => this.during(() => inner.request!(method, params)) } : {}),
      onNotification: (handler) => inner.onNotification(handler),
      ...(inner.onProtocolError ? { onProtocolError: (handler) => inner.onProtocolError!(handler) } : {}),
    };
  }

  /** Someone is about to use the host. */
  touch(): void {
    this.lastAt = Date.now();
  }

  quietFor(ms: number): boolean {
    return this.pending === 0 && Date.now() - this.lastAt >= ms;
  }

  private async during<T>(ask: () => Promise<T>): Promise<T> {
    this.pending += 1;
    try {
      return await ask();
    } finally {
      this.pending -= 1;
      this.touch();
    }
  }
}
