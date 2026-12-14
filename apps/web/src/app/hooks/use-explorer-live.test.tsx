import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createExplorerLiveConnection,
  EXPLORER_LIVE_INITIAL_BACKOFF_MS,
  useExplorerLive,
  type ExplorerLiveClientSocket,
} from "./use-explorer-live";

const reactHarness = vi.hoisted(() => {
  const refs: Array<{ current: unknown }> = [];
  const effects: Array<{ fn: () => void | (() => void); cleanup?: () => void }> = [];
  let refIdx = 0;

  return {
    reset() {
      refs.length = 0;
      effects.length = 0;
      refIdx = 0;
    },
    renderStrict<T>(renderFn: () => T): T {
      refIdx = 0;
      effects.length = 0;
      const result = renderFn();
      // Mount effects
      for (const e of effects) e.cleanup = e.fn() || undefined;
      // StrictMode simulated unmount + remount
      for (const e of effects) e.cleanup?.();
      for (const e of effects) e.cleanup = e.fn() || undefined;
      return result;
    },
    cleanupAll() {
      for (const e of effects) e.cleanup?.();
    },
    useRef<T>(init: T) {
      if (refIdx >= refs.length) refs.push({ current: init });
      return refs[refIdx++] as { current: T };
    },
    useEffect(fn: () => void | (() => void)) {
      effects.push({ fn });
    },
    useCallback<T extends (...args: never[]) => unknown>(fn: T) {
      return fn;
    },
  };
});

vi.mock("react", () => ({
  useRef: reactHarness.useRef,
  useEffect: reactHarness.useEffect,
  useCallback: reactHarness.useCallback,
}));

class FakeSocket implements ExplorerLiveClientSocket {
  readyState = 0; // CONNECTING
  sent: string[] = [];
  closedWith: { code?: number | undefined; reason?: string | undefined } | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  open() {
    this.readyState = 1; // OPEN
    this.onopen?.();
  }

  receive(data: unknown) {
    this.onmessage?.({ data });
  }

  drop(code = 1006, reason = "") {
    this.readyState = 3; // CLOSED
    this.onclose?.({ code, reason });
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code?: number, reason?: string) {
    this.readyState = 3;
    this.closedWith = { code, reason };
  }
}

const FOLDER_1 = "11111111-1111-4111-8111-111111111111";
const FOLDER_2 = "22222222-2222-4222-8222-222222222222";
const OTHER_FOLDER = "33333333-3333-4333-8333-333333333333";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("createExplorerLiveConnection", () => {
  it("subscribes on open, unsubscribes on close, and closes socket when no subscriptions remain", () => {
    const sockets: FakeSocket[] = [];
    const onChildrenChanged = vi.fn();

    const conn = createExplorerLiveConnection({
      url: "ws://localhost/api/explorer/live",
      createSocket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      onChildrenChanged,
      coalesceMs: 0,
    });

    conn.subscribe(FOLDER_1);
    expect(sockets).toHaveLength(1);
    sockets[0]!.open();
    expect(sockets[0]!.sent).toEqual([JSON.stringify({ type: "subscribe", nodeId: FOLDER_1 })]);

    // Valid event on subscribed folder triggers callback; event on unsubscribed folder is ignored
    sockets[0]!.receive(JSON.stringify({ type: "children_changed", nodeId: FOLDER_1 }));
    sockets[0]!.receive(JSON.stringify({ type: "children_changed", nodeId: OTHER_FOLDER }));
    // Invalid JSON or schema is ignored
    sockets[0]!.receive("not-json");
    sockets[0]!.receive(JSON.stringify({ type: "unknown", nodeId: FOLDER_1 }));
    expect(onChildrenChanged).toHaveBeenCalledTimes(1);
    expect(onChildrenChanged).toHaveBeenCalledWith(FOLDER_1);

    // Unsubscribing the last folder sends unsubscribe and closes the socket
    conn.unsubscribe(FOLDER_1);
    expect(sockets[0]!.sent).toEqual([
      JSON.stringify({ type: "subscribe", nodeId: FOLDER_1 }),
      JSON.stringify({ type: "unsubscribe", nodeId: FOLDER_1 }),
    ]);
    expect(sockets[0]!.closedWith).not.toBeNull();
  });

  it("suppresses only the first self-notification within the window without losing another user's update", () => {
    let now = 10_000;
    const sockets: FakeSocket[] = [];
    const onChildrenChanged = vi.fn();

    const conn = createExplorerLiveConnection({
      url: "ws://localhost/api/explorer/live",
      createSocket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      onChildrenChanged,
      coalesceMs: 0,
      selfSuppressMs: 1500,
      now: () => now,
    });

    conn.subscribe(FOLDER_1);
    sockets[0]!.open();

    conn.markLocalMutation(FOLDER_1);
    // Own echo arrives 100ms later -> suppressed
    now += 100;
    sockets[0]!.receive(JSON.stringify({ type: "children_changed", nodeId: FOLDER_1 }));
    expect(onChildrenChanged).not.toHaveBeenCalled();

    // Another user's change arrives 200ms later (still within 1500ms) -> NOT suppressed
    now += 200;
    sockets[0]!.receive(JSON.stringify({ type: "children_changed", nodeId: FOLDER_1 }));
    expect(onChildrenChanged).toHaveBeenCalledTimes(1);
    expect(onChildrenChanged).toHaveBeenCalledWith(FOLDER_1);

    conn.destroy();
  });

  it("coalesces rapid children_changed messages for the same folder", async () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const onChildrenChanged = vi.fn();

    const conn = createExplorerLiveConnection({
      url: "ws://localhost/api/explorer/live",
      createSocket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      onChildrenChanged,
      coalesceMs: 50,
    });

    conn.subscribe(FOLDER_1);
    sockets[0]!.open();

    sockets[0]!.receive(JSON.stringify({ type: "children_changed", nodeId: FOLDER_1 }));
    sockets[0]!.receive(JSON.stringify({ type: "children_changed", nodeId: FOLDER_1 }));
    sockets[0]!.receive(JSON.stringify({ type: "children_changed", nodeId: FOLDER_1 }));
    expect(onChildrenChanged).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(50);
    expect(onChildrenChanged).toHaveBeenCalledTimes(1);
    expect(onChildrenChanged).toHaveBeenCalledWith(FOLDER_1);

    conn.destroy();
  });

  it("reconnects with backoff, resubscribes, and triggers onReconnect; stops on permanent close codes", async () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const onReconnect = vi.fn();

    const conn = createExplorerLiveConnection({
      url: "ws://localhost/api/explorer/live",
      createSocket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      onChildrenChanged: vi.fn(),
      onReconnect,
      coalesceMs: 0,
    });

    conn.setSubscriptions([FOLDER_1, FOLDER_2]);
    expect(sockets).toHaveLength(1);
    sockets[0]!.open();
    expect(onReconnect).not.toHaveBeenCalled();

    // Transient drop -> reconnects after initial backoff, resubscribes, and calls onReconnect
    sockets[0]!.drop(1006);
    await vi.advanceTimersByTimeAsync(EXPLORER_LIVE_INITIAL_BACKOFF_MS);
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    expect(sockets[1]!.sent).toEqual([
      JSON.stringify({ type: "subscribe", nodeId: FOLDER_1 }),
      JSON.stringify({ type: "subscribe", nodeId: FOLDER_2 }),
    ]);
    expect(onReconnect).toHaveBeenCalledWith([FOLDER_1, FOLDER_2]);

    // Permanent close (4403) -> does NOT reconnect
    sockets[1]!.drop(4403, "forbidden");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sockets).toHaveLength(2);

    conn.destroy();
  });

  it("suppresses self-notification only on the tab that created while a second tab of the same user still updates", () => {
    const tab1Sockets: FakeSocket[] = [];
    const tab2Sockets: FakeSocket[] = [];
    const onTab1Changed = vi.fn();
    const onTab2Changed = vi.fn();

    const tab1 = createExplorerLiveConnection({
      url: "ws://localhost/api/explorer/live",
      createSocket: () => {
        const s = new FakeSocket();
        tab1Sockets.push(s);
        return s;
      },
      onChildrenChanged: onTab1Changed,
      coalesceMs: 0,
    });
    const tab2 = createExplorerLiveConnection({
      url: "ws://localhost/api/explorer/live",
      createSocket: () => {
        const s = new FakeSocket();
        tab2Sockets.push(s);
        return s;
      },
      onChildrenChanged: onTab2Changed,
      coalesceMs: 0,
    });

    tab1.subscribe(FOLDER_1);
    tab2.subscribe(FOLDER_1);
    tab1Sockets[0]!.open();
    tab2Sockets[0]!.open();

    // Only tab1 performs the local creation
    tab1.markLocalMutation(FOLDER_1);
    const eventPayload = JSON.stringify({ type: "children_changed", nodeId: FOLDER_1 });
    tab1Sockets[0]!.receive(eventPayload);
    tab2Sockets[0]!.receive(eventPayload);

    expect(onTab1Changed).not.toHaveBeenCalled();
    expect(onTab2Changed).toHaveBeenCalledTimes(1);
    expect(onTab2Changed).toHaveBeenCalledWith(FOLDER_1);

    tab1.destroy();
    tab2.destroy();
  });
});

describe("useExplorerLive (StrictMode lifecycle)", () => {
  it("keeps an active WebSocket connection and delivers children_changed after StrictMode effect cleanup + remount", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { location: { protocol: "http:", host: "localhost:5173" } });
    reactHarness.reset();
    const sockets: FakeSocket[] = [];
    const onChildrenChanged = vi.fn();

    reactHarness.renderStrict(() =>
      useExplorerLive({
        enabled: true,
        connectionKey: "alice:vault-1:1",
        subscribedIds: [FOLDER_1],
        onChildrenChanged,
        createSocket: () => {
          const s = new FakeSocket();
          sockets.push(s);
          return s;
        },
      }),
    );

    // StrictMode creates a socket, destroys it on simulated unmount, and creates a fresh one on remount.
    expect(sockets).toHaveLength(2);
    expect(sockets[0]!.closedWith).not.toBeNull();
    expect(sockets[1]!.closedWith).toBeNull();

    sockets[1]!.open();
    expect(sockets[1]!.sent).toEqual([JSON.stringify({ type: "subscribe", nodeId: FOLDER_1 })]);

    sockets[1]!.receive(JSON.stringify({ type: "children_changed", nodeId: FOLDER_1 }));
    await vi.advanceTimersByTimeAsync(60);
    expect(onChildrenChanged).toHaveBeenCalledTimes(1);
    expect(onChildrenChanged).toHaveBeenCalledWith(FOLDER_1);

    reactHarness.cleanupAll();
    expect(sockets[1]!.closedWith).not.toBeNull();
  });
});
