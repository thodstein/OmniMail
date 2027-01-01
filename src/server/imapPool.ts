/**
 * Small per-account IMAP connection pool.
 *
 * Mailbox providers (Yandex, Mail.ru) cap concurrent IMAP sessions per
 * account, so request/response routes (sync, flags, move, folders) reuse a
 * small number of warm connections instead of opening a new one per call.
 * Long-lived IDLE streams keep their dedicated connection and do not use the
 * pool. The pool is dependency-free and unit-testable with a fake client.
 */

export interface PooledImapClient {
  usable?: boolean;
  connect(): Promise<void>;
  logout(): Promise<void>;
  close(): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface ImapLease<T extends PooledImapClient> {
  client: T;
  /** Release back to the pool; pass true to destroy the connection. */
  release: (destroy?: boolean) => void;
}

export interface ImapPoolOptions<T extends PooledImapClient> {
  factory: (key: string) => T;
  /** Max concurrent/warm connections per key (default 2). */
  maxPerKey?: number;
  /** Idle connections older than this are closed on next acquire (default 60s). */
  idleMs?: number;
  now?: () => number;
}

interface PoolEntry<T> {
  client: T;
  busy: boolean;
  lastUsed: number;
  destroyed: boolean;
  cleanedUp?: boolean;
}

export class ImapConnectionPool<T extends PooledImapClient> {
  private readonly entries = new Map<string, PoolEntry<T>[]>();
  private readonly waiters = new Map<string, Array<() => void>>();
  private readonly maxPerKey: number;
  private readonly idleMs: number;
  private readonly now: () => number;

  constructor(private readonly options: ImapPoolOptions<T>) {
    this.maxPerKey = Math.max(1, options.maxPerKey ?? 2);
    this.idleMs = Math.max(1000, options.idleMs ?? 60_000);
    this.now = options.now ?? Date.now;
  }

  private getList(key: string): PoolEntry<T>[] {
    let list = this.entries.get(key);
    if (!list) {
      list = [];
      this.entries.set(key, list);
    }
    return list;
  }

  private async destroyEntry(entry: PoolEntry<T>): Promise<void> {
    if (entry.cleanedUp) return;
    entry.cleanedUp = true;
    entry.destroyed = true;
    try {
      await entry.client.logout();
    } catch {
      try {
        entry.client.close();
      } catch {
        // ignore close errors
      }
    }
  }

  private wakeWaiter(key: string): void {
    const queue = this.waiters.get(key);
    if (queue && queue.length > 0) {
      const wake = queue.shift();
      if (wake) wake();
    }
  }

  private pruneIdle(key: string): void {
    const list = this.entries.get(key);
    if (!list) return;
    const cutoff = this.now() - this.idleMs;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (!entry.busy && entry.lastUsed < cutoff) {
        list.splice(i, 1);
        void this.destroyEntry(entry);
      }
    }
  }

  private makeLease(key: string, entry: PoolEntry<T>): ImapLease<T> {
    let released = false;
    return {
      client: entry.client,
      release: (destroy = false) => {
        if (released) return;
        released = true;
        const shouldDestroy = destroy || entry.destroyed || entry.client.usable === false;
        entry.busy = false;
        entry.lastUsed = this.now();
        if (shouldDestroy) {
          const list = this.entries.get(key);
          const idx = list ? list.indexOf(entry) : -1;
          if (list && idx >= 0) list.splice(idx, 1);
          void this.destroyEntry(entry);
        }
        this.wakeWaiter(key);
      },
    };
  }

  async acquire(key: string): Promise<ImapLease<T>> {
    for (;;) {
      this.pruneIdle(key);
      const list = this.getList(key);
      const reusable = list.find((e) => !e.busy && !e.destroyed && e.client.usable !== false);
      if (reusable) {
        reusable.busy = true;
        return this.makeLease(key, reusable);
      }
      if (list.length < this.maxPerKey) {
        const client = this.options.factory(key);
        const entry: PoolEntry<T> = { client, busy: true, lastUsed: this.now(), destroyed: false };
        list.push(entry);
        const invalidate = (): void => {
          entry.destroyed = true;
          const idx = list.indexOf(entry);
          if (idx >= 0) list.splice(idx, 1);
          this.wakeWaiter(key);
        };
        try {
          client.on?.('close', invalidate);
          client.on?.('error', invalidate);
          await client.connect();
        } catch (err) {
          entry.destroyed = true;
          const idx = list.indexOf(entry);
          if (idx >= 0) list.splice(idx, 1);
          this.wakeWaiter(key);
          try {
            client.close();
          } catch {
            // ignore close errors
          }
          throw err;
        }
        return this.makeLease(key, entry);
      }
      await new Promise<void>((resolve) => {
        const queue = this.waiters.get(key) || [];
        queue.push(resolve);
        this.waiters.set(key, queue);
      });
    }
  }

  /** Close all pooled connections (used in tests / graceful shutdown). */
  async shutdown(): Promise<void> {
    for (const [key, list] of this.entries) {
      const entries = list.splice(0, list.length);
      this.entries.delete(key);
      for (const entry of entries) {
        await this.destroyEntry(entry);
      }
    }
  }
}
