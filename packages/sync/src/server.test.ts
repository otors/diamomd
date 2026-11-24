import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { applyAwarenessUpdate, Awareness } from "y-protocols/awareness";
import { readSyncMessage } from "y-protocols/sync";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import * as Y from "yjs";
import { ConnectionTimeout, InternalError, ResetConnection, ServerShutdown } from "./close-events.js";
import type { SyncConnection } from "./connection.js";
import { awarenessMessage, MessageType, syncStep1Message, updateMessage } from "./messages.js";
import type { PersistenceErrorContext, SyncPersistence } from "./persistence.js";
import { SyncServer, type SyncServerOptions } from "./server.js";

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

class MemoryPersistence implements SyncPersistence {
  readonly states = new Map<string, Uint8Array>();
  loads = 0;
  failingLoads = 0;
  #gate: Promise<void> | undefined;
  #release: (() => void) | undefined;

  hold() {
    this.#gate = new Promise((resolve) => (this.#release = resolve));
  }

  release() {
    this.#release?.();
    this.#gate = undefined;
  }

  storeText(documentName: string, text: string) {
    const doc = new Y.Doc();
    doc.getText("content").insert(0, text);
    this.states.set(documentName, Y.encodeStateAsUpdate(doc));
    doc.destroy();
  }

  async load(documentName: string, doc: Y.Doc) {
    this.loads++;
    await this.#gate;
    if (this.failingLoads > 0) {
      this.failingLoads--;
      throw new Error("load failed");
    }
    const state = this.states.get(documentName);
    if (state) Y.applyUpdate(doc, state);
  }

  readonly stores: { text: string; changedAt: Date }[] = [];
  failingStores = 0;
  activeStores = 0;
  maxActiveStores = 0;
  #storeGate: Promise<void> | undefined;
  #releaseStores: (() => void) | undefined;

  holdStores() {
    this.#storeGate = new Promise((resolve) => (this.#releaseStores = resolve));
  }

  releaseStores() {
    this.#releaseStores?.();
    this.#storeGate = undefined;
  }

  async store(documentName: string, doc: Y.Doc, changedAt: Date) {
    const state = Y.encodeStateAsUpdate(doc);
    const text = doc.getText("content").toString();
    this.activeStores++;
    this.maxActiveStores = Math.max(this.maxActiveStores, this.activeStores);
    try {
      await this.#storeGate;
      if (this.failingStores > 0) {
        this.failingStores--;
        throw new Error("store failed");
      }
      this.states.set(documentName, state);
      this.stores.push({ text, changedAt });
    } finally {
      this.activeStores--;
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

async function flush() {
  await new Promise((resolve) => setImmediate(resolve));
  settle();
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

describe("SyncServer loading stored documents", () => {
  let persistence: MemoryPersistence;
  let onError: Mock<(error: unknown, context: PersistenceErrorContext) => void>;

  function start() {
    persistence = new MemoryPersistence();
    onError = vi.fn();
    server = new SyncServer({ persistence, onError });
  }

  it("gives a client the stored content", async () => {
    start();
    persistence.storeText("note", "stored");

    const a = connect();
    await flush();

    expect(a.text.toString()).toBe("stored");
  });

  it("sends nothing until the document has loaded, and keeps what the client sent meanwhile", async () => {
    start();
    persistence.storeText("note", "stored ");
    persistence.hold();

    const a = connect();
    a.text.insert(0, "typed");
    a.setPresence({ name: "a" });
    settle();
    expect(a.receivedTypes).toEqual([]);

    persistence.release();
    await flush();

    const b = connect();
    settle();
    expect(b.text.toString()).toBe(a.text.toString());
    expect(b.text.toString()).toContain("stored ");
    expect(b.text.toString()).toContain("typed");
    expect(b.awareness.getStates().get(a.doc.clientID)).toEqual({ name: "a" });
  });

  it("loads a document once for clients that connect while it is loading", async () => {
    start();
    persistence.storeText("note", "shared");
    persistence.hold();

    const a = connect();
    const b = connect();
    persistence.release();
    await flush();

    expect(persistence.loads).toBe(1);
    expect(a.text.toString()).toBe("shared");
    expect(b.text.toString()).toBe("shared");
  });

  it("closes waiting clients with 1011 when loading fails, and loads again for the next client", async () => {
    start();
    persistence.storeText("note", "second try");
    persistence.failingLoads = 1;

    const a = connect();
    const b = connect();
    await flush();

    expect(a.closedWith).toEqual({ code: InternalError.code, reason: InternalError.reason });
    expect(b.closedWith).toEqual({ code: InternalError.code, reason: InternalError.reason });
    expect(server.hasDocument("note")).toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.any(Error), { documentName: "note", operation: "load" });

    const next = connect();
    await flush();
    expect(persistence.loads).toBe(2);
    expect(next.text.toString()).toBe("second try");
  });

  it("drops a document whose only client left while it was loading", async () => {
    start();
    persistence.hold();

    const a = connect();
    a.leave();
    expect(server.hasDocument("note")).toBe(true);

    persistence.release();
    await flush();
    expect(server.hasDocument("note")).toBe(false);
  });

  it("closes waiting clients with 1001 on destroy and waits for the load to finish", async () => {
    start();
    persistence.hold();
    const a = connect();

    let destroyed = false;
    const destroying = server.destroy().then(() => (destroyed = true));
    expect(a.closedWith?.code).toBe(ServerShutdown.code);
    await flush();
    expect(destroyed).toBe(false);

    persistence.release();
    await destroying;
    expect(server.hasDocument("note")).toBe(false);
  });

  it("resets a client that sends too much while the document is loading", async () => {
    start();
    persistence.hold();

    const a = connect();
    for (let i = 0; i <= 1000; i++) a.connection.handleMessage(awarenessMessage(a.awareness, []));

    expect(a.closedWith).toEqual({ code: ResetConnection.code, reason: ResetConnection.reason });
    persistence.release();
    await flush();
    expect(server.hasDocument("note")).toBe(false);
  });
});

describe("SyncServer saving documents", () => {
  let persistence: MemoryPersistence;
  let onError: Mock<(error: unknown, context: PersistenceErrorContext) => void>;

  async function start(options: SyncServerOptions = {}) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    persistence = new MemoryPersistence();
    onError = vi.fn();
    server = new SyncServer({ persistence, onError, ...options });
    const client = connect();
    await flush();
    return client;
  }

  function type(client: TestClient, text: string) {
    client.text.insert(client.text.length, text);
    settle();
  }

  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const savedTexts = () => persistence.stores.map((store) => store.text);

  it("saves once, 2 s after a burst of edits", async () => {
    const a = await start();

    type(a, "a");
    await advance(500);
    type(a, "b");
    await advance(500);
    type(a, "c");
    await advance(1999);
    expect(savedTexts()).toEqual([]);

    await advance(1);
    expect(savedTexts()).toEqual(["abc"]);
  });

  it("saves constant typing no later than 10 s after the first unsaved edit", async () => {
    const a = await start();

    for (let i = 0; i < 9; i++) {
      type(a, "x");
      await advance(1000);
    }
    expect(savedTexts()).toEqual([]);

    type(a, "x");
    await advance(1000);
    expect(savedTexts()).toEqual(["xxxxxxxxxx"]);
  });

  it("records when the document last changed, not when it was saved", async () => {
    const a = await start();

    const editedAt = Date.now();
    type(a, "x");
    await advance(2000);

    expect(persistence.stores[0]?.changedAt.getTime()).toBe(editedAt);
  });

  it("saves right away when the last client leaves, then drops the document", async () => {
    const a = await start();

    type(a, "bye");
    a.leave();
    await flush();

    expect(savedTexts()).toEqual(["bye"]);
    expect(server.hasDocument("note")).toBe(false);
  });

  it("does not save a document that was only loaded", async () => {
    const a = await start();

    a.leave();
    await flush();

    expect(persistence.stores).toEqual([]);
    expect(server.hasDocument("note")).toBe(false);
  });

  it("keeps the document for a client that joins while it is saved on leave", async () => {
    const a = await start();
    persistence.holdStores();

    type(a, "kept");
    a.leave();
    const b = connect();
    settle();
    persistence.releaseStores();
    await flush();

    expect(server.hasDocument("note")).toBe(true);
    expect(b.text.toString()).toBe("kept");

    b.leave();
    expect(server.hasDocument("note")).toBe(false);
  });

  it("never runs two saves of a document at once", async () => {
    const a = await start();
    persistence.holdStores();

    type(a, "1");
    await advance(2000);
    type(a, "2");
    await advance(2000);
    expect(persistence.activeStores).toBe(1);

    persistence.releaseStores();
    await flush();
    expect(persistence.maxActiveStores).toBe(1);
    expect(savedTexts()).toEqual(["1", "12"]);
  });

  it("retries a failed save with backoff and reports each failure", async () => {
    const a = await start();
    persistence.failingStores = 2;

    type(a, "x");
    await advance(2000);
    expect(onError).toHaveBeenCalledTimes(1);

    await advance(999);
    expect(onError).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(onError).toHaveBeenCalledTimes(2);

    type(a, "y");
    await advance(1999);
    expect(savedTexts()).toEqual([]);
    await advance(1);
    expect(savedTexts()).toEqual(["xy"]);
    expect(onError).toHaveBeenCalledWith(expect.any(Error), { documentName: "note", operation: "store" });
  });

  it("saves what a client was typing when the server shuts down", async () => {
    const a = await start();

    type(a, "typing");
    await server.destroy();

    expect(savedTexts()).toEqual(["typing"]);
    expect(a.closedWith?.code).toBe(ServerShutdown.code);
    expect(server.hasDocument("note")).toBe(false);
  });

  it("stops retrying at shutdown after the flush timeout and reports the lost changes", async () => {
    const a = await start({ shutdownFlushTimeoutMs: 3000 });
    persistence.failingStores = Infinity;

    type(a, "lost");
    const destroying = server.destroy();
    await advance(3000);
    await destroying;

    expect(onError).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: "Unsaved changes were lost at shutdown" }),
      { documentName: "note", operation: "store" },
    );
    expect(server.hasDocument("note")).toBe(false);
  });

  it("keeps the content across a restart", async () => {
    const a = await start();

    type(a, "survives");
    await server.destroy();

    server = new SyncServer({ persistence, onError });
    const b = connect();
    await flush();
    expect(b.text.toString()).toBe("survives");
  });
});
