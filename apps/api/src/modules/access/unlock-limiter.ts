import {
  SECRET_MAX_ATTEMPTS_PER_IP,
  SECRET_MAX_ATTEMPTS_PER_NODE,
  SECRET_MAX_ATTEMPTS_PER_NODE_IP,
  SECRET_WINDOW_MS_PER_IP,
  SECRET_WINDOW_MS_PER_NODE,
  SECRET_WINDOW_MS_PER_NODE_IP,
} from "@diamomd/shared/vaults";

type CounterEntry = {
  count: number;
  resetAt: number;
};

export interface UnlockLimiterOptions {
  maxPerNodeIp?: number;
  windowMsPerNodeIp?: number;
  maxPerNode?: number;
  windowMsPerNode?: number;
  maxPerIp?: number;
  windowMsPerIp?: number;
  maxEntries?: number;
  maxConcurrent?: number;
  now?: () => number;
}

export type LimitCheckResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

const DEFAULT_MAX_ENTRIES = 10_000;
/** Each argon2id verification uses ~64 MiB; cap concurrent checks to ~512 MiB without unbounded queuing. */
const DEFAULT_MAX_CONCURRENT = 8;

function getActiveEntry(map: Map<string, CounterEntry>, key: string, now: number): CounterEntry | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.resetAt <= now) {
    map.delete(key);
    return null;
  }
  return entry;
}

function pruneExpired(map: Map<string, CounterEntry>, now: number): void {
  for (const [key, entry] of map) {
    if (entry.resetAt <= now) map.delete(key);
  }
}

/**
 * Ensures room for a new key without ever evicting entries that are locked out
 * or near the limit (`count >= ceil(maxLimit / 2)`). Returns 429 retry-after
 * if the map is full of protected entries.
 */
function ensureCapacity(
  map: Map<string, CounterEntry>,
  key: string,
  maxEntries: number,
  maxLimit: number,
  now: number,
): { hasRoom: true } | { hasRoom: false; retryAfterSeconds: number } {
  if (map.has(key)) return { hasRoom: true };
  if (map.size < maxEntries) return { hasRoom: true };

  pruneExpired(map, now);
  if (map.size < maxEntries) return { hasRoom: true };

  const protectedThreshold = Math.ceil(maxLimit / 2);
  let soonestReset = Infinity;
  for (const [candidateKey, candidate] of map) {
    if (candidate.resetAt < soonestReset) soonestReset = candidate.resetAt;
    if (candidate.count < protectedThreshold) {
      map.delete(candidateKey);
      if (map.size < maxEntries) return { hasRoom: true };
    }
  }

  const retryAfterMs = Number.isFinite(soonestReset) ? Math.max(1000, soonestReset - now) : 60_000;
  return { hasRoom: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) };
}

function incrementEntry(
  map: Map<string, CounterEntry>,
  key: string,
  windowMs: number,
  maxEntries: number,
  maxLimit: number,
  now: number,
): CounterEntry | null {
  const existing = getActiveEntry(map, key, now);
  if (existing) {
    const next: CounterEntry = { count: existing.count + 1, resetAt: existing.resetAt };
    map.delete(key);
    map.set(key, next);
    return next;
  }

  const cap = ensureCapacity(map, key, maxEntries, maxLimit, now);
  if (!cap.hasRoom) return null;

  const next: CounterEntry = { count: 1, resetAt: now + windowMs };
  map.set(key, next);
  return next;
}

/**
 * Bounded in-memory rate limiter and concurrency guard for secret unlock attempts.
 * Counts only failed attempts, checks lockouts before hashing, never evicts
 * locked-out or near-limit entries (rejecting new entries with 429 when full),
 * and caps concurrent argon2id work.
 */
export class UnlockLimiter {
  readonly #maxPerNodeIp: number;
  readonly #windowMsPerNodeIp: number;
  readonly #maxPerNode: number;
  readonly #windowMsPerNode: number;
  readonly #maxPerIp: number;
  readonly #windowMsPerIp: number;
  readonly #maxEntries: number;
  readonly #maxConcurrent: number;
  readonly #now: () => number;
  readonly #nodeIpCounters = new Map<string, CounterEntry>();
  readonly #nodeCounters = new Map<string, CounterEntry>();
  readonly #ipCounters = new Map<string, CounterEntry>();
  #activeVerifications = 0;

  constructor(options: UnlockLimiterOptions = {}) {
    this.#maxPerNodeIp = options.maxPerNodeIp ?? SECRET_MAX_ATTEMPTS_PER_NODE_IP;
    this.#windowMsPerNodeIp = options.windowMsPerNodeIp ?? SECRET_WINDOW_MS_PER_NODE_IP;
    this.#maxPerNode = options.maxPerNode ?? SECRET_MAX_ATTEMPTS_PER_NODE;
    this.#windowMsPerNode = options.windowMsPerNode ?? SECRET_WINDOW_MS_PER_NODE;
    this.#maxPerIp = options.maxPerIp ?? SECRET_MAX_ATTEMPTS_PER_IP;
    this.#windowMsPerIp = options.windowMsPerIp ?? SECRET_WINDOW_MS_PER_IP;
    this.#maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.#maxConcurrent = options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT;
    this.#now = options.now ?? (() => Date.now());
  }

  get nodeIpSize(): number {
    return this.#nodeIpCounters.size;
  }

  get nodeSize(): number {
    return this.#nodeCounters.size;
  }

  get ipSize(): number {
    return this.#ipCounters.size;
  }

  check(nodeId: string, ip: string): LimitCheckResult {
    const now = this.#now();
    const nodeIpKey = `${nodeId}:${ip}`;
    const nodeIp = getActiveEntry(this.#nodeIpCounters, nodeIpKey, now);
    const node = getActiveEntry(this.#nodeCounters, nodeId, now);
    const ipEntry = getActiveEntry(this.#ipCounters, ip, now);

    let blockedUntil = 0;
    if (nodeIp && nodeIp.count >= this.#maxPerNodeIp) blockedUntil = Math.max(blockedUntil, nodeIp.resetAt);
    if (node && node.count >= this.#maxPerNode) blockedUntil = Math.max(blockedUntil, node.resetAt);
    if (ipEntry && ipEntry.count >= this.#maxPerIp) blockedUntil = Math.max(blockedUntil, ipEntry.resetAt);

    if (blockedUntil > now) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((blockedUntil - now) / 1000)) };
    }

    // If any table is full of locked-out/near-limit entries and can't admit a new key, reject with 429.
    for (const [map, key, maxLimit] of [
      [this.#nodeIpCounters, nodeIpKey, this.#maxPerNodeIp],
      [this.#nodeCounters, nodeId, this.#maxPerNode],
      [this.#ipCounters, ip, this.#maxPerIp],
    ] as const) {
      const cap = ensureCapacity(map, key, this.#maxEntries, maxLimit, now);
      if (!cap.hasRoom) return { allowed: false, retryAfterSeconds: cap.retryAfterSeconds };
    }

    return { allowed: true };
  }

  recordFailure(nodeId: string, ip: string): number {
    const now = this.#now();
    const nodeIp = incrementEntry(
      this.#nodeIpCounters,
      `${nodeId}:${ip}`,
      this.#windowMsPerNodeIp,
      this.#maxEntries,
      this.#maxPerNodeIp,
      now,
    );
    const node = incrementEntry(
      this.#nodeCounters,
      nodeId,
      this.#windowMsPerNode,
      this.#maxEntries,
      this.#maxPerNode,
      now,
    );
    const ipEntry = incrementEntry(this.#ipCounters, ip, this.#windowMsPerIp, this.#maxEntries, this.#maxPerIp, now);

    const remainingCandidates = [
      nodeIp ? this.#maxPerNodeIp - nodeIp.count : 0,
      node ? this.#maxPerNode - node.count : 0,
      ipEntry ? this.#maxPerIp - ipEntry.count : 0,
    ];
    return Math.max(0, Math.min(...remainingCandidates));
  }

  tryAcquireSlot(): (() => void) | null {
    if (this.#activeVerifications >= this.#maxConcurrent) return null;
    this.#activeVerifications += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#activeVerifications -= 1;
    };
  }
}

declare module "fastify" {
  interface FastifyInstance {
    unlockLimiter: UnlockLimiter;
  }
}
