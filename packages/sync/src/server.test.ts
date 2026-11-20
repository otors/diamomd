import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { applyAwarenessUpdate, Awareness } from "y-protocols/awareness";
import { readSyncMessage } from "y-protocols/sync";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { ConnectionTimeout, ResetConnection, ServerShutdown } from "./close-events.js";
import type { SyncConnection } from "./connection.js";
import { awarenessMessage, MessageType, syncStep1Message, updateMessage } from "./messages.js";
import { SyncServer } from "./server.js";

interface AwarenessChanges {
  added: number[];
  updated: number[];
  removed: number[];
}

/** Plays the client side of the y-websocket protocol over in-memory queues, delivered by `settle`. */
class TestClient {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  readonly text = this.doc.getText("content");
  readonly receivedTypes: number[] = [];
  closedWith: { code: number | undefined; reason: string | undefined } | undefined;

  readonly #toClient: Uint8Array[] = [];
  readonly #toServer: Uint8Array[] = [];
  readonly connection: SyncConnection;

  constructor(server: SyncServer, documentName: string) {
    this.awareness.setLocalState(null);
    this.connection = server.handleConnection(
      {
        send: (data) => this.#toClient.push(data),
        close: (code, reason) => {
          this.closedWith = { code, reason };
        },
      },
      documentName,
    );
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin !== this) this.#toServer.push(updateMessage(update));
    });
    this.awareness.on("update", ({ added, updated, removed }: AwarenessChanges, origin: unknown) => {
      if (origin === "local") this.#toServer.push(awarenessMessage(this.awareness, [...added, ...updated, ...removed]));
    });
    this.#toServer.push(syncStep1Message(this.doc));
  }

  setPresence(state: Record<string, unknown>) {
    this.awareness.setLocalState(state);
  }

  /** Delivers everything queued in both directions; returns whether anything moved. */
  pump(): boolean {
    const moved = this.#toServer.length + this.#toClient.length > 0;
    for (const data of this.#toServer.splice(0)) this.connection.handleMessage(data);
    for (const data of this.#toClient.splice(0)) this.#receive(data);
    return moved;
  }

  leave() {
    this.connection.handleClose();
  }

  destroy() {
    this.awareness.destroy();
    this.doc.destroy();
  }

  #receive(data: Uint8Array) {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    this.receivedTypes.push(type);
    if (type === MessageType.Sync) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MessageType.Sync);
      readSyncMessage(decoder, encoder, this.doc, this);
      if (encoding.length(encoder) > 1) this.#toServer.push(encoding.toUint8Array(encoder));
    } else if (type === MessageType.Awareness) {
      applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this);
    }
  }
}

let server: SyncServer;
const clients: TestClient[] = [];

function connect(documentName = "note") {
  const client = new TestClient(server, documentName);
  clients.push(client);
  return client;
}

function settle() {
  while (clients.some((client) => client.pump()));
}

afterEach(async () => {
  await server.destroy();
  for (const client of clients.splice(0)) client.destroy();
  vi.useRealTimers();
});

describe("SyncServer", () => {
  it("keeps two clients typing at the same time identical", () => {
    server = new SyncServer();
    const a = connect();
    const b = connect();
    settle();

    for (let i = 0; i < 100; i++) {
      a.text.insert(Math.floor(Math.random() * (a.text.length + 1)), "a");
      b.text.insert(Math.floor(Math.random() * (b.text.length + 1)), "b");
      if (i % 10 === 0) settle();
    }
    settle();

    expect(a.text.length).toBe(200);
    expect(b.text.toString()).toBe(a.text.toString());
  });

  it("gives a client that joins later the current document", () => {
    server = new SyncServer();
    const a = connect();
    a.text.insert(0, "hello");
    settle();

    const late = connect();
    settle();

    expect(late.text.toString()).toBe("hello");
  });

  it("keeps documents with different names apart", () => {
    server = new SyncServer();
    const a = connect("one");
    const b = connect("two");
    a.text.insert(0, "only in one");
    settle();

    expect(b.text.toString()).toBe("");
  });

  it("drops a document from memory when its last connection leaves", () => {
    server = new SyncServer();
    const a = connect();
    const b = connect();
    a.text.insert(0, "gone");
    settle();

    a.leave();
    expect(server.hasDocument("note")).toBe(true);
    b.leave();
    expect(server.hasDocument("note")).toBe(false);

    const next = connect();
    settle();
    expect(next.text.toString()).toBe("");
  });

  it("sends awareness to every connection, the sender included, and removes it when the sender leaves", () => {
    server = new SyncServer();
    const a = connect();
    const b = connect();
    settle();

    a.setPresence({ name: "a" });
    settle();

    expect(b.awareness.getStates().get(a.doc.clientID)).toEqual({ name: "a" });
    expect(a.receivedTypes).toContain(MessageType.Awareness);

    a.leave();
    settle();
    expect(b.awareness.getStates().has(a.doc.clientID)).toBe(false);
  });

  it("closes every connection with 1001 on destroy, and refuses new ones afterwards", async () => {
    server = new SyncServer();
    const a = connect();
    const b = connect();
    settle();

    await server.destroy();

    expect(a.closedWith).toEqual({ code: ServerShutdown.code, reason: ServerShutdown.reason });
    expect(b.closedWith).toEqual({ code: ServerShutdown.code, reason: ServerShutdown.reason });
    expect(server.hasDocument("note")).toBe(false);

    const late = connect();
    expect(late.closedWith?.code).toBe(ServerShutdown.code);
    expect(server.hasDocument("note")).toBe(false);
  });

  it("closes a connection that stays silent past the idle timeout", () => {
    vi.useFakeTimers();
    server = new SyncServer({ idleTimeoutMs: 1000 });
    const a = connect();

    vi.advanceTimersByTime(900);
    a.setPresence({ name: "a" });
    settle();
    vi.advanceTimersByTime(900);
    expect(a.closedWith).toBeUndefined();

    vi.advanceTimersByTime(200);
    expect(a.closedWith).toEqual({ code: ConnectionTimeout.code, reason: ConnectionTimeout.reason });
    expect(server.hasDocument("note")).toBe(false);
  });

  it.each([
    ["an empty message", []],
    ["an unknown sync step", [MessageType.Sync, 9]],
    ["an update that is not valid Yjs", [MessageType.Sync, 2, 3, 200, 200, 200]],
  ])("resets a connection that sends %s", (_, bytes) => {
    server = new SyncServer();
    const a = connect();
    const b = connect();
    settle();

    a.connection.handleMessage(new Uint8Array(bytes));

    expect(a.closedWith).toEqual({ code: ResetConnection.code, reason: ResetConnection.reason });
    expect(b.closedWith).toBeUndefined();
    expect(server.hasDocument("note")).toBe(true);
  });
});
