import { RESOLVE_MAX_REQUESTS_PER_IP, RESOLVE_WINDOW_MS_PER_IP } from "@diamomd/shared/vaults";
import type { LimitCheckResult } from "./unlock-limiter.js";

type ResolveEntry = {
  count: number;
  resetAt: number;
};

export interface ResolveLimiterOptions {
  maxPerIp?: number;
  windowMsPerIp?: number;
  maxEntries?: number;
  now?: () => number;
}

const DEFAULT_MAX_ENTRIES = 10_000;

/**
 * Bounded in-memory per-IP rate limiter for path resolution requests.
 * Checked before database queries; never evicts entries at or near the limit.
 */
export class ResolveLimiter {
  readonly #maxPerIp: number;
  readonly #windowMsPerIp: number;
  readonly #maxEntries: number;
  readonly #now: () => number;
  readonly #ipCounters = new Map<string, ResolveEntry>();

  constructor(options: ResolveLimiterOptions = {}) {
    this.#maxPerIp = options.maxPerIp ?? RESOLVE_MAX_REQUESTS_PER_IP;
    this.#windowMsPerIp = options.windowMsPerIp ?? RESOLVE_WINDOW_MS_PER_IP;
    this.#maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.#now = options.now ?? (() => Date.now());
  }

  get size(): number {
    return this.#ipCounters.size;
  }

  consume(ip: string): LimitCheckResult {
    const now = this.#now();
    const existing = this.#ipCounters.get(ip);
    if (existing && existing.resetAt > now) {
      if (existing.count >= this.#maxPerIp) {
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
      }
      this.#ipCounters.delete(ip);
      this.#ipCounters.set(ip, { count: existing.count + 1, resetAt: existing.resetAt });
      return { allowed: true };
    }

    if (existing) this.#ipCounters.delete(ip);

    if (this.#ipCounters.size >= this.#maxEntries) {
      for (const [key, entry] of this.#ipCounters) {
        if (entry.resetAt <= now) this.#ipCounters.delete(key);
      }
    }

    if (this.#ipCounters.size >= this.#maxEntries) {
      const protectedThreshold = Math.ceil(this.#maxPerIp / 2);
      let soonestReset = Infinity;
      for (const [key, entry] of this.#ipCounters) {
        if (entry.resetAt < soonestReset) soonestReset = entry.resetAt;
        if (entry.count < protectedThreshold) {
          this.#ipCounters.delete(key);
          break;
        }
      }
      if (this.#ipCounters.size >= this.#maxEntries) {
        const retryAfterMs = Number.isFinite(soonestReset) ? Math.max(1000, soonestReset - now) : 60_000;
        return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) };
      }
    }

    this.#ipCounters.set(ip, { count: 1, resetAt: now + this.#windowMsPerIp });
    return { allowed: true };
  }
}

declare module "fastify" {
  interface FastifyInstance {
    resolveLimiter: ResolveLimiter;
  }
}
