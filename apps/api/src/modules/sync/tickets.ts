import { randomBytes } from "node:crypto";

export interface SyncTicket {
  ticket: string;
  expiresAt: Date;
}

export interface SyncTicketStoreOptions {
  ttlMs?: number;
}

/**
 * Short-lived, single-use tickets that let a client upgrade to a node's sync WebSocket after a REST
 * access check. Kept in memory: like the live documents, this assumes one server process.
 */
export class SyncTicketStore {
  readonly #tickets = new Map<string, { nodeId: string; expiresAt: number }>();
  readonly #ttlMs: number;

  constructor({ ttlMs = 30_000 }: SyncTicketStoreOptions = {}) {
    this.#ttlMs = ttlMs;
  }

  get size(): number {
    return this.#tickets.size;
  }

  issue(nodeId: string): SyncTicket {
    const now = Date.now();
    this.#sweepExpired(now);
    const ticket = randomBytes(32).toString("base64url");
    const expiresAt = now + this.#ttlMs;
    this.#tickets.set(ticket, { nodeId, expiresAt });
    return { ticket, expiresAt: new Date(expiresAt) };
  }

  /** Any attempt uses the ticket up, including one for the wrong node. */
  consume(ticket: string, nodeId: string): boolean {
    const entry = this.#tickets.get(ticket);
    if (!entry) return false;
    this.#tickets.delete(ticket);
    return entry.nodeId === nodeId && Date.now() < entry.expiresAt;
  }

  #sweepExpired(now: number): void {
    for (const [ticket, { expiresAt }] of this.#tickets) {
      if (expiresAt <= now) this.#tickets.delete(ticket);
    }
  }
}
