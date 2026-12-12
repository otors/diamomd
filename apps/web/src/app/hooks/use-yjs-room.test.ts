import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebsocketProvider } from "y-websocket";
import type * as Y from "yjs";
import { ApiError } from "../../lib/notes-api.js";
import {
  createYjsRoomConnection,
  MAX_BACKOFF_MS,
  type CreateProviderFn,
  type YjsRoomState,
} from "../../lib/collab/yjs-room-connection.js";

type ProviderTestHandle = {
  provider: WebsocketProvider;
  connectSpy: ReturnType<typeof vi.fn>;
  disconnectSpy: ReturnType<typeof vi.fn>;
  destroySpy: ReturnType<typeof vi.fn>;
  emitStatus: (status: "connecting" | "connected" | "disconnected") => void;
  emitSync: (synced: boolean) => void;
  emitClose: (code: number, reason?: string) => void;
};

function setupTestProvider() {
  const handles: ProviderTestHandle[] = [];

  const createProvider: CreateProviderFn = (serverUrl, roomname, doc, options) => {
    const provider = new WebsocketProvider(serverUrl, roomname, doc as Y.Doc, {
      ...options,
      connect: false,
      disableBc: true,
    });

    const connectSpy = vi.fn(() => {
      provider.shouldConnect = true;
      provider.emit("status", [{ status: "connecting" }]);
    });
    const disconnectSpy = vi.fn(() => {
      provider.shouldConnect = false;
    });
    const originalDestroy = provider.destroy.bind(provider);
    const destroySpy = vi.fn(() => {
      originalDestroy();
    });

    provider.connect = connectSpy;
    provider.disconnect = disconnectSpy;
    provider.destroy = destroySpy;

    handles.push({
      provider,
      connectSpy,
      disconnectSpy,
      destroySpy,
      emitStatus: (status) => {
        provider.wsconnected = status === "connected";
        provider.emit("status", [{ status }]);
      },
      emitSync: (synced) => {
        provider.synced = synced;
      },
      emitClose: (code, reason = "") => {
        provider.wsconnected = false;
        provider.synced = false;
        provider.emit("connection-close", [{ code, reason } as CloseEvent, provider]);
      },
    });

    return provider;
  };

  return {
    createProvider,
    latest: (): ProviderTestHandle => {
      const handle = handles[handles.length - 1];
      if (!handle) throw new Error("Provider has not been created yet");
      return handle;
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("createYjsRoomConnection", () => {
  const cleanups: Array<() => void> = [];

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function startConnection(
    requestSyncTicket: (noteId: string, signal?: AbortSignal) => Promise<{ ticket: string; expiresAt: string }>,
    createProvider: CreateProviderFn,
  ) {
    let latestState: YjsRoomState = {
      room: null,
      synced: false,
      initialized: false,
      status: "connecting",
      permanentError: null,
      error: null,
    };

    const cleanup = createYjsRoomConnection({
      noteId: "note-1",
      serverUrl: "ws://localhost:3333/api/sync",
      requestSyncTicket,
      createProvider,
      lifecycleTarget: new EventTarget(),
      onStateChange: (next) => {
        latestState = next;
      },
    });
    cleanups.push(cleanup);

    return {
      cleanup,
      state: () => latestState,
    };
  }

  it("(a) fetches a fresh ticket and updates provider.params before each reconnect, keeping initialized true", async () => {
    let ticketCounter = 0;
    const requestSyncTicket = vi.fn(async () => {
      ticketCounter += 1;
      return { ticket: `ticket-${ticketCounter}`, expiresAt: new Date(Date.now() + 30_000).toISOString() };
    });
    const providers = setupTestProvider();

    const conn = startConnection(requestSyncTicket, providers.createProvider);
    await flushMicrotasks();

    const handle = providers.latest();
    expect(requestSyncTicket).toHaveBeenCalledTimes(1);
    expect(handle.provider.params).toEqual({ ticket: "ticket-1" });
    expect(handle.provider.maxBackoffTime).toBe(MAX_BACKOFF_MS);

    handle.emitStatus("connected");
    handle.emitSync(true);
    expect(conn.state()).toMatchObject({
      status: "connected",
      synced: true,
      initialized: true,
      permanentError: null,
    });

    // Simulate transient network drop (1006).
    handle.emitClose(1006);
    expect(conn.state()).toMatchObject({
      status: "disconnected",
      synced: false,
      initialized: true,
      permanentError: null,
    });
    expect(handle.provider.shouldConnect).toBe(false);
    expect(requestSyncTicket).toHaveBeenCalledTimes(1);

    // Advance past initial 200ms backoff -> new ticket requested, params updated, connect() called.
    await vi.advanceTimersByTimeAsync(200);
    expect(requestSyncTicket).toHaveBeenCalledTimes(2);
    expect(handle.provider.params).toEqual({ ticket: "ticket-2" });
    expect(handle.connectSpy).toHaveBeenCalledTimes(1);

    handle.emitStatus("connected");
    handle.emitSync(true);
    expect(conn.state()).toMatchObject({
      status: "connected",
      synced: true,
      initialized: true,
      permanentError: null,
    });
  });

  it("(b) stops reconnecting and sets permanentError on 404 from requestSyncTicket", async () => {
    const requestSyncTicket = vi
      .fn<() => Promise<{ ticket: string; expiresAt: string }>>()
      .mockResolvedValueOnce({ ticket: "ticket-1", expiresAt: new Date(Date.now() + 30_000).toISOString() })
      .mockRejectedValueOnce(new ApiError("Not found", 404, "NOTE_NOT_FOUND"));
    const providers = setupTestProvider();

    const conn = startConnection(requestSyncTicket, providers.createProvider);
    await flushMicrotasks();

    const handle = providers.latest();
    handle.emitStatus("connected");
    handle.emitSync(true);

    // Transient disconnect triggers a reconnect attempt, which gets 404 on sync-ticket.
    handle.emitClose(1006);
    await vi.advanceTimersByTimeAsync(200);
    await flushMicrotasks();

    expect(conn.state()).toMatchObject({
      status: "disconnected",
      permanentError: "not_found",
      synced: false,
    });
    expect(handle.disconnectSpy).toHaveBeenCalledTimes(1);

    // No further attempts should happen even after advancing timers well past maxBackoffTime.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(requestSyncTicket).toHaveBeenCalledTimes(2);
    expect(handle.connectSpy).not.toHaveBeenCalled();
  });

  it("(c) stops reconnecting and disconnects provider on close 4403", async () => {
    const requestSyncTicket = vi.fn(async () => ({
      ticket: "ticket-1",
      expiresAt: new Date(Date.now() + 30_000).toISOString(),
    }));
    const providers = setupTestProvider();

    const conn = startConnection(requestSyncTicket, providers.createProvider);
    await flushMicrotasks();

    const handle = providers.latest();
    handle.emitStatus("connected");
    handle.emitSync(true);

    handle.emitClose(4403, "forbidden");

    expect(conn.state()).toMatchObject({
      status: "disconnected",
      permanentError: "forbidden",
      synced: false,
    });
    expect(handle.disconnectSpy).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(requestSyncTicket).toHaveBeenCalledTimes(1);
    expect(handle.connectSpy).not.toHaveBeenCalled();
  });

  it("(d) retries with backoff on network/5xx error during ticket fetch without setting permanentError", async () => {
    const requestSyncTicket = vi
      .fn<() => Promise<{ ticket: string; expiresAt: string }>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new ApiError("Server error", 503))
      .mockResolvedValueOnce({ ticket: "ticket-ok", expiresAt: new Date(Date.now() + 30_000).toISOString() });
    const providers = setupTestProvider();

    const conn = startConnection(requestSyncTicket, providers.createProvider);
    await flushMicrotasks();

    expect(requestSyncTicket).toHaveBeenCalledTimes(1);
    expect(conn.state().permanentError).toBeNull();
    expect(conn.state().status).toBe("disconnected");

    // 1st retry after 200ms -> 503
    await vi.advanceTimersByTimeAsync(200);
    expect(requestSyncTicket).toHaveBeenCalledTimes(2);
    expect(conn.state().permanentError).toBeNull();
    expect(conn.state().status).toBe("disconnected");

    // 2nd retry after 400ms -> succeeds
    await vi.advanceTimersByTimeAsync(399);
    expect(requestSyncTicket).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(requestSyncTicket).toHaveBeenCalledTimes(3);

    const handle = providers.latest();
    expect(handle.provider.params).toEqual({ ticket: "ticket-ok" });
    expect(conn.state().permanentError).toBeNull();
  });

  it("(e) cancels pending timers and aborts in-flight ticket requests on cleanup", async () => {
    const signals: AbortSignal[] = [];
    const requestSyncTicket = vi.fn((_noteId: string, signal?: AbortSignal) => {
      if (signal) signals.push(signal);
      if (signals.length === 1) {
        return Promise.resolve({ ticket: "ticket-1", expiresAt: new Date(Date.now() + 30_000).toISOString() });
      }
      // Keep the second ticket request pending so we can assert abort on cleanup.
      return new Promise<{ ticket: string; expiresAt: string }>(() => {});
    });
    const providers = setupTestProvider();

    const conn = startConnection(requestSyncTicket, providers.createProvider);
    await flushMicrotasks();

    const handle = providers.latest();
    handle.emitClose(1006);

    // Trigger the scheduled reconnect so a ticket request is in flight, then unmount.
    await vi.advanceTimersByTimeAsync(200);
    expect(requestSyncTicket).toHaveBeenCalledTimes(2);
    expect(signals[1]?.aborted).toBe(false);

    conn.cleanup();

    expect(signals[1]?.aborted).toBe(true);
    expect(handle.destroySpy).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(requestSyncTicket).toHaveBeenCalledTimes(2);
  });

  it("(f) stops without reconnect loop when a previously valid grant is invalidated (404 on reconnect ticket)", async () => {
    const requestSyncTicket = vi
      .fn()
      .mockResolvedValueOnce({ ticket: "ticket-1", expiresAt: new Date(Date.now() + 30_000).toISOString() })
      .mockRejectedValueOnce(new ApiError("No note has this id.", 404, "NOTE_NOT_FOUND"));
    const providers = setupTestProvider();

    const conn = startConnection(requestSyncTicket, providers.createProvider);
    await flushMicrotasks();
    providers.latest().emitStatus("connected");
    providers.latest().emitSync(true);

    // Simulate drop after secret rotation, then reconnect ticket returns 404.
    providers.latest().emitClose(1006);
    await vi.advanceTimersByTimeAsync(200);
    await flushMicrotasks();

    expect(conn.state().permanentError).toBe("not_found");
    expect(conn.state().status).toBe("disconnected");

    // Advance well past MAX_BACKOFF_MS: must never retry again.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(requestSyncTicket).toHaveBeenCalledTimes(2);
  });

  it("(g) replaces the read-only connection cleanly with a single new write connection on unlock without reconnecting the old one", async () => {
    const requestSyncTicket = vi
      .fn()
      .mockResolvedValueOnce({ ticket: "read-ticket", expiresAt: new Date(Date.now() + 30_000).toISOString() })
      .mockResolvedValueOnce({ ticket: "write-ticket", expiresAt: new Date(Date.now() + 30_000).toISOString() });
    const providers = setupTestProvider();

    const readConn = startConnection(requestSyncTicket, providers.createProvider);
    await flushMicrotasks();
    const readHandle = providers.latest();
    readHandle.emitStatus("connected");
    readHandle.emitSync(true);
    expect(readConn.state().initialized).toBe(true);

    // Unlock flips readOnly -> useYjsRoom cleans up old connection and opens a single new one.
    readConn.cleanup();
    expect(readHandle.destroySpy).toHaveBeenCalledTimes(1);

    const writeConn = startConnection(requestSyncTicket, providers.createProvider);
    await flushMicrotasks();
    const writeHandle = providers.latest();
    writeHandle.emitStatus("connected");
    writeHandle.emitSync(true);

    expect(requestSyncTicket).toHaveBeenCalledTimes(2);
    expect(writeHandle.provider.params).toEqual({ ticket: "write-ticket" });
    expect(writeConn.state().initialized).toBe(true);

    // Old connection never schedules a reconnect.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(requestSyncTicket).toHaveBeenCalledTimes(2);
    writeConn.cleanup();
  });
});
