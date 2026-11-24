import type { OpenNoteResponse, SyncTicketResponse } from "@diamomd/shared/notes";
import { eq, sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { buildApp } from "../../app.js";
import { nodeContent } from "../../db/schema.js";
import { TEST_DATABASE_URL } from "../../test/database-url.js";

let app: Awaited<ReturnType<typeof buildApp>>;
let syncUrl: string;
let appClosed = false;
const clients: { doc: Y.Doc; provider: WebsocketProvider }[] = [];

beforeAll(async () => {
  app = await buildApp();
  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address();
  if (address === null || typeof address === "string") throw new Error("Expected a TCP address");
  syncUrl = `ws://127.0.0.1:${address.port}/sync`;
});

afterAll(async () => {
  if (!appClosed) await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE nodes CASCADE`);
});

afterEach(() => {
  for (const { doc, provider } of clients.splice(0)) {
    provider.destroy();
    doc.destroy();
  }
  vi.useRealTimers();
});

async function openNote(path: string) {
  const response = await app.inject({ method: "POST", url: "/notes/anonymous/open", payload: { path } });
  return response.json<OpenNoteResponse>();
}

async function ticketFor(noteId: string) {
  const response = await app.inject({ method: "POST", url: `/notes/${noteId}/sync-ticket` });
  return response.json<SyncTicketResponse>().ticket;
}

async function connect(noteId: string) {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(syncUrl, noteId, doc, {
    params: { ticket: await ticketFor(noteId) },
    WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
    disableBc: true,
  });
  clients.push({ doc, provider });
  await new Promise<void>((resolve) => {
    if (provider.synced) return resolve();
    provider.on("sync", (synced) => synced && resolve());
  });
  return { doc, provider, text: doc.getText("content") };
}

/** Status code of the HTTP response that refused the upgrade, or "open" if the socket opened. */
function upgradeStatus(url: string) {
  return new Promise<number | "open">((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.on("unexpected-response", (_request, response) => {
      resolve(response.statusCode ?? 0);
      socket.terminate();
    });
    socket.on("open", () => {
      resolve("open");
      socket.terminate();
    });
    socket.on("error", (error) => {
      if (!error.message.startsWith("Unexpected server response")) reject(error);
    });
  });
}

describe("sync WebSocket", () => {
  it("keeps two clients typing at the same time identical", async () => {
    const note = await openNote("shared");
    const a = await connect(note.id);
    const b = await connect(note.id);

    for (let i = 0; i < 100; i++) {
      a.text.insert(Math.floor(Math.random() * (a.text.length + 1)), "a");
      b.text.insert(Math.floor(Math.random() * (b.text.length + 1)), "b");
      if (i % 10 === 0) await new Promise((resolve) => setImmediate(resolve));
    }

    await vi.waitFor(() => {
      expect(a.text.length).toBe(200);
      expect(b.text.toString()).toBe(a.text.toString());
    });

    const late = await connect(note.id);
    expect(late.text.toString()).toBe(a.text.toString());
  });

  it("keeps different notes apart", async () => {
    const one = await connect((await openNote("one")).id);
    const two = await connect((await openNote("two")).id);

    one.text.insert(0, "only in one");
    const probe = await connect(one.provider.roomname);

    expect(probe.text.toString()).toBe("only in one");
    expect(two.text.toString()).toBe("");
  });

  it("drops the note's document from memory after its last client leaves", async () => {
    const note = await openNote("temporary");
    const a = await connect(note.id);
    const b = await connect(note.id);
    expect(app.sync.hasDocument(note.id)).toBe(true);

    a.provider.destroy();
    b.provider.destroy();

    await vi.waitFor(() => expect(app.sync.hasDocument(note.id)).toBe(false));
  });
});

describe("sync persistence", () => {
  async function leaveAll(noteId: string) {
    for (const { provider } of clients) provider.destroy();
    await vi.waitFor(() => expect(app.sync.hasDocument(noteId)).toBe(false));
  }

  it("saves a note when its last client leaves and shows it again on reopen", async () => {
    const note = await openNote("kept");
    const a = await connect(note.id);
    a.text.insert(0, "still here");

    await leaveAll(note.id);

    const [row] = await app.db.select().from(nodeContent).where(eq(nodeContent.nodeId, note.id));
    expect(row).toMatchObject({ plainText: "still here", isEmpty: false });
    expect(row?.lastActivityAt).toBeInstanceOf(Date);
    expect((await openNote("kept")).text).toBe("still here");

    const reopened = await connect(note.id);
    expect(reopened.text.toString()).toBe("still here");
  });

  it("keeps the edits of two writers typing at once", async () => {
    const note = await openNote("both");
    const a = await connect(note.id);
    const b = await connect(note.id);

    a.text.insert(0, "from a");
    b.text.insert(0, "from b");
    await vi.waitFor(() => expect(b.text.length).toBe(12));

    await leaveAll(note.id);

    const reopened = await connect(note.id);
    expect(reopened.text.toString()).toContain("from a");
    expect(reopened.text.toString()).toContain("from b");
  });

  it("shows a Sprint 1 note's text once to clients that open it at the same time", async () => {
    const note = await openNote("sprint1");
    await app.db.insert(nodeContent).values({ nodeId: note.id, plainText: "old text" });

    const [a, b] = await Promise.all([connect(note.id), connect(note.id)]);
    await vi.waitFor(() => expect(b.text.toString()).toBe(a.text.toString()));

    expect(a.text.toString()).toBe("old text");
  });
});

describe("sync WebSocket upgrade checks", () => {
  it("refuses a connection without a ticket", async () => {
    const note = await openNote("private");

    expect(await upgradeStatus(`${syncUrl}/${note.id}`)).toBe(401);
  });

  it("refuses a ticket that is unknown", async () => {
    const note = await openNote("private");

    expect(await upgradeStatus(`${syncUrl}/${note.id}?ticket=made-up`)).toBe(401);
  });

  it("refuses a ticket that was already used", async () => {
    const note = await openNote("private");
    const ticket = await ticketFor(note.id);

    expect(await upgradeStatus(`${syncUrl}/${note.id}?ticket=${ticket}`)).toBe("open");
    expect(await upgradeStatus(`${syncUrl}/${note.id}?ticket=${ticket}`)).toBe(401);
  });

  it("refuses a ticket issued for another note", async () => {
    const note = await openNote("private");
    const other = await openNote("other");

    expect(await upgradeStatus(`${syncUrl}/${note.id}?ticket=${await ticketFor(other.id)}`)).toBe(401);
  });

  it("refuses a ticket that has expired", async () => {
    const note = await openNote("private");
    const ticket = await ticketFor(note.id);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 30_000);

    expect(await upgradeStatus(`${syncUrl}/${note.id}?ticket=${ticket}`)).toBe(401);
  });

  it("gives the same answer for a note that does not exist, so it reveals nothing", async () => {
    expect(await upgradeStatus(`${syncUrl}/44444444-4444-4444-8444-444444444444?ticket=made-up`)).toBe(401);
  });

  it("refuses a valid ticket once its note is gone", async () => {
    const note = await openNote("deleted");
    const ticket = await ticketFor(note.id);
    await app.db.execute(sql`DELETE FROM nodes WHERE id = ${note.id}`);

    expect(await upgradeStatus(`${syncUrl}/${note.id}?ticket=${ticket}`)).toBe(404);
  });

  it("refuses an id that is not a UUID", async () => {
    expect(await upgradeStatus(`${syncUrl}/not-a-uuid?ticket=made-up`)).toBe(400);
  });
});

// Closes the app, so it must stay last in this file.
describe("server shutdown", () => {
  it("saves what was being typed, closes live connections with 1001 and drops their documents", async () => {
    const note = await openNote("closing");
    const a = await connect(note.id);
    const b = await connect(note.id);
    const closeCodes: (number | undefined)[] = [];
    a.provider.on("connection-close", (event) => closeCodes.push(event?.code));

    a.text.insert(0, "typed just before shutdown");
    await vi.waitFor(() => expect(b.text.toString()).toBe("typed just before shutdown"));
    await app.close();
    appClosed = true;

    expect(closeCodes).toEqual([1001]);
    expect(app.sync.hasDocument(note.id)).toBe(false);

    // The app's pool is closed by now.
    const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    try {
      const { rows } = await client.query<{ plain_text: string }>(
        "SELECT plain_text FROM node_content WHERE node_id = $1",
        [note.id],
      );
      expect(rows[0]?.plain_text).toBe("typed just before shutdown");
    } finally {
      await client.end();
    }
  });
});
