import {
  EXPLORER_LIVE_COALESCE_MS,
  EXPLORER_LIVE_MAX_CONNECTIONS_PER_CLIENT,
  EXPLORER_LIVE_MAX_MESSAGES_PER_SEC,
  EXPLORER_LIVE_MAX_PAYLOAD_BYTES,
  EXPLORER_LIVE_MAX_SUBSCRIPTIONS,
  explorerLiveClientMessageSchema,
  type ExplorerLiveServerMessage,
} from "@diamomd/shared/vaults";
import { Forbidden, MessageTooBig, ServerShutdown } from "@diamomd/sync";
import type { SecretGrant } from "../access/types.js";

export type ExplorerLiveSocket = {
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
};

export type ExplorerAuthorizeFn = (nodeId: string, viewerId: string | null, grants: SecretGrant[]) => Promise<boolean>;

export type ExplorerLiveHubOptions = {
  maxPayloadBytes?: number;
  maxSubscriptions?: number;
  maxMessagesPerSec?: number;
  maxConnectionsPerClient?: number;
  coalesceMs?: number;
  now?: () => number;
};

export type ExplorerLiveClient = {
  readonly socket: ExplorerLiveSocket;
  readonly viewerId: string | null;
  readonly grants: SecretGrant[];
  readonly ownerKey: string;
  readonly subscriptions: Set<string>;
  readonly messageTimestamps: number[];
  closed: boolean;
};

const MESSAGE_WINDOW_MS = 1000;

/**
 * In-memory pub/sub hub for live explorer updates (`children_changed`).
 *
 * Keeps subscriptions (`nodeId -> Set<client>`) in process memory, which assumes
 * a single API instance (multi-instance deployments would need external pub/sub).
 */
export class ExplorerLiveHub {
  readonly #clients = new Set<ExplorerLiveClient>();
  readonly #byNodeId = new Map<string, Set<ExplorerLiveClient>>();
  readonly #byOwnerKey = new Map<string, Set<ExplorerLiveClient>>();
  readonly #pendingCoalesce = new Map<string, ReturnType<typeof setTimeout>>();

  readonly #maxPayloadBytes: number;
  readonly #maxSubscriptions: number;
  readonly #maxMessagesPerSec: number;
  readonly #maxConnectionsPerClient: number;
  readonly #coalesceMs: number;
  readonly #now: () => number;
  #destroyed = false;

  constructor(options: ExplorerLiveHubOptions = {}) {
    this.#maxPayloadBytes = options.maxPayloadBytes ?? EXPLORER_LIVE_MAX_PAYLOAD_BYTES;
    this.#maxSubscriptions = options.maxSubscriptions ?? EXPLORER_LIVE_MAX_SUBSCRIPTIONS;
    this.#maxMessagesPerSec = options.maxMessagesPerSec ?? EXPLORER_LIVE_MAX_MESSAGES_PER_SEC;
    this.#maxConnectionsPerClient = options.maxConnectionsPerClient ?? EXPLORER_LIVE_MAX_CONNECTIONS_PER_CLIENT;
    this.#coalesceMs = options.coalesceMs ?? EXPLORER_LIVE_COALESCE_MS;
    this.#now = options.now ?? (() => Date.now());
  }

  get clientCount(): number {
    return this.#clients.size;
  }

  getSubscriberCount(nodeId: string): number {
    return this.#byNodeId.get(nodeId)?.size ?? 0;
  }

  registerClient({
    socket,
    viewerId,
    grants,
    ip,
  }: {
    socket: ExplorerLiveSocket;
    viewerId: string | null;
    grants: SecretGrant[];
    ip: string;
  }): ExplorerLiveClient | null {
    if (this.#destroyed) {
      socket.close(ServerShutdown.code, ServerShutdown.reason);
      return null;
    }

    const ownerKey = viewerId ? `user:${viewerId}` : `ip:${ip}`;
    const existing = this.#byOwnerKey.get(ownerKey);
    if (existing && existing.size >= this.#maxConnectionsPerClient) {
      socket.close(Forbidden.code, "too_many_connections");
      return null;
    }

    const client: ExplorerLiveClient = {
      socket,
      viewerId,
      grants,
      ownerKey,
      subscriptions: new Set(),
      messageTimestamps: [],
      closed: false,
    };

    this.#clients.add(client);
    if (existing) {
      existing.add(client);
    } else {
      this.#byOwnerKey.set(ownerKey, new Set([client]));
    }

    return client;
  }

  unregisterClient(client: ExplorerLiveClient): void {
    if (client.closed) return;
    client.closed = true;

    for (const nodeId of client.subscriptions) {
      const subscribers = this.#byNodeId.get(nodeId);
      if (!subscribers) continue;
      subscribers.delete(client);
      if (subscribers.size === 0) {
        this.#byNodeId.delete(nodeId);
      }
    }
    client.subscriptions.clear();

    const ownerClients = this.#byOwnerKey.get(client.ownerKey);
    if (ownerClients) {
      ownerClients.delete(client);
      if (ownerClients.size === 0) {
        this.#byOwnerKey.delete(client.ownerKey);
      }
    }

    this.#clients.delete(client);
  }

  async handleRawMessage(
    client: ExplorerLiveClient,
    raw: Buffer | string,
    authorize: ExplorerAuthorizeFn,
  ): Promise<void> {
    if (client.closed || this.#destroyed) return;

    const byteLength = typeof raw === "string" ? Buffer.byteLength(raw, "utf8") : raw.byteLength;
    if (byteLength > this.#maxPayloadBytes) {
      this.#reject(client, MessageTooBig.code, MessageTooBig.reason);
      return;
    }

    const now = this.#now();
    const cutoff = now - MESSAGE_WINDOW_MS;
    while (client.messageTimestamps.length > 0 && client.messageTimestamps[0]! <= cutoff) {
      client.messageTimestamps.shift();
    }
    if (client.messageTimestamps.length >= this.#maxMessagesPerSec) {
      this.#reject(client, Forbidden.code, "rate_limited");
      return;
    }
    client.messageTimestamps.push(now);

    let parsedJson: unknown;
    try {
      const text = typeof raw === "string" ? raw : raw.toString("utf8");
      parsedJson = JSON.parse(text);
    } catch {
      this.#reject(client, Forbidden.code, "invalid_message");
      return;
    }

    const parsed = explorerLiveClientMessageSchema.safeParse(parsedJson);
    if (!parsed.success) {
      this.#reject(client, Forbidden.code, "invalid_message");
      return;
    }

    const msg = parsed.data;
    if (msg.type === "subscribe") {
      const allowed = await authorize(msg.nodeId, client.viewerId, client.grants);
      if (client.closed || this.#destroyed) return;

      if (allowed && !client.subscriptions.has(msg.nodeId)) {
        if (client.subscriptions.size >= this.#maxSubscriptions) {
          this.#reject(client, Forbidden.code, "too_many_subscriptions");
          return;
        }
        client.subscriptions.add(msg.nodeId);
        let subscribers = this.#byNodeId.get(msg.nodeId);
        if (!subscribers) {
          subscribers = new Set();
          this.#byNodeId.set(msg.nodeId, subscribers);
        }
        subscribers.add(client);
      }

      // P7 parity: always answer identically whether authorized, missing, hidden, anonymous, or ungranted.
      this.#send(client, { type: "subscribed", nodeId: msg.nodeId });
      return;
    }

    // msg.type === "unsubscribe"
    if (client.subscriptions.delete(msg.nodeId)) {
      const subscribers = this.#byNodeId.get(msg.nodeId);
      if (subscribers) {
        subscribers.delete(client);
        if (subscribers.size === 0) {
          this.#byNodeId.delete(msg.nodeId);
        }
      }
    }
    this.#send(client, { type: "unsubscribed", nodeId: msg.nodeId });
  }

  /**
   * Schedules a coalesced `children_changed` event for `nodeId`.
   * Repeated calls within `coalesceMs` are collapsed into a single broadcast.
   */
  notifyChildrenChanged(nodeId: string): void {
    if (this.#destroyed) return;
    if (!this.#byNodeId.has(nodeId)) return;
    if (this.#pendingCoalesce.has(nodeId)) return;

    if (this.#coalesceMs <= 0) {
      this.#broadcastChildrenChanged(nodeId);
      return;
    }

    const timer = setTimeout(() => {
      this.#pendingCoalesce.delete(nodeId);
      this.#broadcastChildrenChanged(nodeId);
    }, this.#coalesceMs);
    timer.unref();
    this.#pendingCoalesce.set(nodeId, timer);
  }

  /** Re-evaluates all subscriptions of a single client, silently dropping any that lost visibility. */
  async reauthorizeClient(client: ExplorerLiveClient, authorize: ExplorerAuthorizeFn): Promise<void> {
    for (const nodeId of [...client.subscriptions]) {
      if (client.closed || this.#destroyed) return;
      const allowed = await authorize(nodeId, client.viewerId, client.grants);
      if (!allowed) {
        client.subscriptions.delete(nodeId);
        const subscribers = this.#byNodeId.get(nodeId);
        if (subscribers) {
          subscribers.delete(client);
          if (subscribers.size === 0) {
            this.#byNodeId.delete(nodeId);
          }
        }
      }
    }
  }

  /** Re-evaluates all subscribers of `nodeId`, silently dropping any that lost visibility. */
  async reauthorizeNode(
    nodeId: string,
    authorize: ExplorerAuthorizeFn,
    options?: { notifyRemoved?: boolean },
  ): Promise<void> {
    const subscribers = this.#byNodeId.get(nodeId);
    if (!subscribers || subscribers.size === 0) return;

    for (const client of [...subscribers]) {
      if (client.closed || this.#destroyed) continue;
      const allowed = await authorize(nodeId, client.viewerId, client.grants);
      if (!allowed) {
        if (options?.notifyRemoved) {
          this.#send(client, { type: "children_changed", nodeId });
        }
        client.subscriptions.delete(nodeId);
        subscribers.delete(client);
      }
    }

    if (subscribers.size === 0) {
      this.#byNodeId.delete(nodeId);
    }
  }

  /** Re-evaluates subscribers across a set of subtree node IDs, skipping nodes with no active subscribers. */
  async reauthorizeSubtree(
    nodeIds: readonly string[],
    authorize: ExplorerAuthorizeFn,
    options?: { notifyRemoved?: boolean },
  ): Promise<void> {
    for (const nodeId of nodeIds) {
      if (this.#destroyed) return;
      if (!this.#byNodeId.has(nodeId)) continue;
      await this.reauthorizeNode(nodeId, authorize, options);
    }
  }

  destroy(): void {
    this.#destroyed = true;
    for (const timer of this.#pendingCoalesce.values()) {
      clearTimeout(timer);
    }
    this.#pendingCoalesce.clear();

    for (const client of [...this.#clients]) {
      client.socket.close(ServerShutdown.code, ServerShutdown.reason);
      this.unregisterClient(client);
    }
  }

  #broadcastChildrenChanged(nodeId: string): void {
    if (this.#destroyed) return;
    const subscribers = this.#byNodeId.get(nodeId);
    if (!subscribers || subscribers.size === 0) return;

    const payload = JSON.stringify({ type: "children_changed", nodeId } satisfies ExplorerLiveServerMessage);
    for (const client of subscribers) {
      if (!client.closed) {
        client.socket.send(payload);
      }
    }
  }

  #send(client: ExplorerLiveClient, message: ExplorerLiveServerMessage): void {
    if (!client.closed) {
      client.socket.send(JSON.stringify(message));
    }
  }

  #reject(client: ExplorerLiveClient, code: number, reason: string): void {
    client.socket.close(code, reason);
    this.unregisterClient(client);
  }
}
