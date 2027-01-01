/**
 * Minimal fixed-window-per-key rate limiter (no dependencies, unit-testable).
 * Used by the server for /api/mail, /api/ai and /api/alerts to stop a runaway
 * client or LAN caller from flooding upstream providers.
 */

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSec: number;
}

export interface RateLimiter {
  check(key: string): RateLimitDecision;
  reset(): void;
}

export function createRateLimiter(options: { limit: number; windowMs: number; now?: () => number }): RateLimiter {
  const limit = Math.max(1, Math.floor(options.limit));
  const windowMs = Math.max(1000, options.windowMs);
  const now = options.now ?? Date.now;
  const hits = new Map<string, number[]>();

  return {
    check(key: string): RateLimitDecision {
      const t = now();
      const cutoff = t - windowMs;
      const list = (hits.get(key) || []).filter((ts) => ts > cutoff);
      if (list.length >= limit) {
        hits.set(key, list);
        const retryMs = Math.max(0, list[0] + windowMs - t);
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(retryMs / 1000)) };
      }
      list.push(t);
      hits.set(key, list);
      return { allowed: true, retryAfterSec: 0 };
    },
    reset(): void {
      hits.clear();
    },
  };
}
