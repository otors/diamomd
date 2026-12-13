import { Forbidden, MessageTooBig } from "@diamomd/sync";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExplorerLiveHub, type ExplorerLiveSocket } from "./hub.js";

function createFakeSocket() {
  const sent: string[] = [];
  let closed: { code?: number | undefined; reason?: string | undefined } | null = null;
  const socket: ExplorerLiveSocket = {
    send: (data) => sent.push(data),
    close: (code, reason) => {
      closed = { code, reason };
    },
  };
  return {
    socket,
    sent,
    get closed() {
      return closed;
    },
  };
}

const NODE_A = "11111111-1111-4111-8111-111111111111";
const NODE_B = "22222222-2222-4222-8222-222222222222";
const NODE_C = "33333333-3333-4333-8333-333333333333";

afterEach(() => {
  vi.useRealTimers();
});

describe("ExplorerLiveHub", () => {
  it("coalesces repeated notifyChildrenChanged calls within coalesceMs into one broadcast", async () => {
    vi.useFakeTimers();
    const hub = new ExplorerLiveHub({ coalesceMs: 150 });
    const fake = createFakeSocket();
    const client = hub.registerClient({ socket: fake.socket, viewerId: "u1", grants: [], ip: "127.0.0.1" })!;

    await hub.handleRawMessage(client, JSON.stringify({ type: "subscribe", nodeId: NODE_A }), async () => true);
    fake.sent.length = 0;

    hub.notifyChildrenChanged(NODE_A);
    hub.notifyChildrenChanged(NODE_A);
    hub.notifyChildrenChanged(NODE_A);

    expect(fake.sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(150);

    expect(fake.sent).toEqual([JSON.stringify({ type: "children_changed", nodeId: NODE_A })]);
    const parsed = JSON.parse(fake.sent[0]!) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(["nodeId", "type"]);

    hub.destroy();
  });

  it("enforces maxSubscriptions, maxMessagesPerSec, maxConnectionsPerClient, and maxPayloadBytes", async () => {
    let now = 1000;
    const hub = new ExplorerLiveHub({
      maxSubscriptions: 2,
      maxMessagesPerSec: 3,
      maxConnectionsPerClient: 2,
      maxPayloadBytes: 128,
      coalesceMs: 0,
      now: () => now,
    });

    // Connection limit
    const s1 = createFakeSocket();
    const s2 = createFakeSocket();
    const s3 = createFakeSocket();
    const c1 = hub.registerClient({ socket: s1.socket, viewerId: null, grants: [], ip: "10.0.0.1" })!;
    const c2 = hub.registerClient({ socket: s2.socket, viewerId: null, grants: [], ip: "10.0.0.1" })!;
    const c3 = hub.registerClient({ socket: s3.socket, viewerId: null, grants: [], ip: "10.0.0.1" });
    expect(c1).not.toBeNull();
    expect(c2).not.toBeNull();
    expect(c3).toBeNull();
    expect(s3.closed?.code).toBe(Forbidden.code);

    // Subscription limit
    await hub.handleRawMessage(c1, JSON.stringify({ type: "subscribe", nodeId: NODE_A }), async () => true);
    await hub.handleRawMessage(c1, JSON.stringify({ type: "subscribe", nodeId: NODE_B }), async () => true);
    await hub.handleRawMessage(c1, JSON.stringify({ type: "subscribe", nodeId: NODE_C }), async () => true);
    expect(s1.closed?.code).toBe(Forbidden.code);
    expect(hub.getSubscriberCount(NODE_A)).toBe(0);

    // Message rate limit
    await hub.handleRawMessage(c2, JSON.stringify({ type: "subscribe", nodeId: NODE_A }), async () => true);
    await hub.handleRawMessage(c2, JSON.stringify({ type: "unsubscribe", nodeId: NODE_A }), async () => true);
    await hub.handleRawMessage(c2, JSON.stringify({ type: "subscribe", nodeId: NODE_A }), async () => true);
    await hub.handleRawMessage(c2, JSON.stringify({ type: "unsubscribe", nodeId: NODE_A }), async () => true);
    expect(s2.closed?.code).toBe(Forbidden.code);

    // Payload size limit
    now += 2000;
    const s4 = createFakeSocket();
    const c4 = hub.registerClient({ socket: s4.socket, viewerId: "u2", grants: [], ip: "10.0.0.2" })!;
    await hub.handleRawMessage(c4, "x".repeat(129), async () => true);
    expect(s4.closed?.code).toBe(MessageTooBig.code);

    hub.destroy();
  });

  it("closes on malformed or unknown messages without echoing payload", async () => {
    const hub = new ExplorerLiveHub({ coalesceMs: 0 });
    const fake = createFakeSocket();
    const client = hub.registerClient({ socket: fake.socket, viewerId: "u1", grants: [], ip: "127.0.0.1" })!;

    await hub.handleRawMessage(client, "not-json-secret-echo", async () => true);
    expect(fake.closed?.code).toBe(Forbidden.code);
    expect(fake.closed?.reason).not.toContain("secret");
    expect(fake.sent).toEqual([]);

    const fake2 = createFakeSocket();
    const client2 = hub.registerClient({ socket: fake2.socket, viewerId: "u1", grants: [], ip: "127.0.0.1" })!;
    await hub.handleRawMessage(client2, JSON.stringify({ type: "unknown", nodeId: NODE_A }), async () => true);
    expect(fake2.closed?.code).toBe(Forbidden.code);
    expect(fake2.sent).toEqual([]);

    hub.destroy();
  });

  it("reauthorizes subscriptions and removes those that lost visibility, and cleans up on unregister", async () => {
    const hub = new ExplorerLiveHub({ coalesceMs: 0 });
    const fake = createFakeSocket();
    const client = hub.registerClient({ socket: fake.socket, viewerId: "u1", grants: [], ip: "127.0.0.1" })!;

    await hub.handleRawMessage(client, JSON.stringify({ type: "subscribe", nodeId: NODE_A }), async () => true);
    await hub.handleRawMessage(client, JSON.stringify({ type: "subscribe", nodeId: NODE_B }), async () => true);
    expect(hub.getSubscriberCount(NODE_A)).toBe(1);
    expect(hub.getSubscriberCount(NODE_B)).toBe(1);

    await hub.reauthorizeClient(client, async (id) => id === NODE_A);
    expect(hub.getSubscriberCount(NODE_A)).toBe(1);
    expect(hub.getSubscriberCount(NODE_B)).toBe(0);

    await hub.reauthorizeNode(NODE_A, async () => false);
    expect(hub.getSubscriberCount(NODE_A)).toBe(0);

    hub.unregisterClient(client);
    expect(hub.clientCount).toBe(0);
    hub.destroy();
  });
});
