import type { OpenNoteResponse, SyncTicketResponse } from "@diamomd/shared/notes";
import type { VaultNode } from "@diamomd/shared/vaults";
import { eq, sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { buildApp } from "../../app.js";
import { nodeContent, nodeSecrets } from "../../db/schema.js";
import { TEST_DATABASE_URL } from "../../test/database-url.js";
import { GRANT_COOKIE_NAME, signGrant } from "../access/grants.js";

let app: Awaited<ReturnType<typeof buildApp>>;
let syncUrl: string;
let appClosed = false;
const clients: { doc: Y.Doc; provider: WebsocketProvider }[] = [];

beforeAll(async () => {
  app = await buildApp();
  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address();
  if (address === null || typeof address === "string") throw new Error("Expected a TCP address");
  syncUrl = `ws://127.0.0.1:${address.port}/api/sync`;
});

afterAll(async () => {
  if (!appClosed) await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
});

afterEach(() => {
  for (const { doc, provider } of clients.splice(0)) {
    provider.destroy();
    doc.destroy();
  }
  vi.useRealTimers();
});

async function openNote(path: string) {
  const response = await app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path } });
  return response.json<OpenNoteResponse>();
}

async function ticketFor(noteId: string, cookie?: string) {
  const response = await app.inject({
    method: "POST",
    url: `/api/notes/${noteId}/sync-ticket`,
    headers: cookie ? { cookie } : {},
  });
  return response.json<SyncTicketResponse>().ticket;
}

async function connect(noteId: string, cookie?: string) {
  const doc = new Y.Doc();
  const SocketClass = cookie
    ? class extends WebSocket {
        constructor(url: string, protocols?: string | string[]) {
          super(url, protocols, { headers: { cookie } });
        }
      }
    : WebSocket;
  const provider = new WebsocketProvider(syncUrl, noteId, doc, {
    params: { ticket: await ticketFor(noteId, cookie) },
    WebSocketPolyfill: SocketClass as unknown as typeof globalThis.WebSocket,
    disableBc: true,
  });
  clients.push({ doc, provider });
  await new Promise<void>((resolve) => {
    if (provider.synced) return resolve();
    provider.on("sync", (synced) => synced && resolve());
  });
  return { doc, provider, text: doc.getText("content") };
}

/** Close code and reason when the server rejects a WebSocket right after upgrade. */
function closeDetails(url: string, headers?: Record<string, string>) {
  return new Promise<{ code: number; reason: string }>((resolve, reject) => {
    const socket = new WebSocket(url, { headers });
    socket.on("unexpected-response", (_request, response) => {
      reject(new Error(`Unexpected HTTP response ${response.statusCode}`));
      socket.terminate();
    });
    socket.on("close", (code, reason) => resolve({ code, reason: reason.toString() }));
    socket.on("error", reject);
  });
}

function rejectDetails(url: string, headers?: Record<string, string>) {
  return new Promise<{ code: number; reason: string; messages: number }>((resolve, reject) => {
    let messages = 0;
    const socket = new WebSocket(url, { headers });
    socket.on("unexpected-response", (_request, response) => {
      reject(new Error(`Unexpected HTTP response ${response.statusCode}`));
      socket.terminate();
    });
    socket.on("message", () => {
      messages += 1;
    });
    socket.on("close", (code, reason) => resolve({ code, reason: reason.toString(), messages }));
    socket.on("error", reject);
  });
}

async function signUp(username: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    payload: { email: `${username.toLowerCase()}@example.com`, username, name: username, password: "abcdefg1" },
  });
  expect(response.statusCode).toBe(200);
  return String(response.headers["set-cookie"]).split(";")[0]!;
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

describe("sync WebSocket connection checks", () => {
  it("closes with 4401 without a ticket and does not load the note", async () => {
    const note = await openNote("private");

    expect(await closeDetails(`${syncUrl}/${note.id}`)).toEqual({ code: 4401, reason: "unauthorized" });
    expect(app.sync.hasDocument(note.id)).toBe(false);
  });

  it("closes with 4401 for an unknown ticket and does not load the note", async () => {
    const note = await openNote("private");

    expect(await closeDetails(`${syncUrl}/${note.id}?ticket=made-up`)).toEqual({
      code: 4401,
      reason: "unauthorized",
    });
    expect(app.sync.hasDocument(note.id)).toBe(false);
  });

  it("closes with 4401 when reusing a ticket and does not load the note", async () => {
    const note = await openNote("private");
    const ticket = await ticketFor(note.id);

    const first = await connect(note.id);
    expect(app.sync.hasDocument(note.id)).toBe(true);
    first.provider.destroy();
    await vi.waitFor(() => expect(app.sync.hasDocument(note.id)).toBe(false));

    // Reuse a freshly issued ticket after consuming it once.
    const socket = new WebSocket(`${syncUrl}/${note.id}?ticket=${ticket}`);
    const firstClose = new Promise<{ code: number; reason: string }>((resolve) =>
      socket.on("close", (code, reason) => resolve({ code, reason: reason.toString() })),
    );
    await new Promise<void>((resolve) => socket.on("open", () => resolve()));
    socket.close();
    await firstClose;

    const reusedTicket = await ticketFor(note.id);
    const second = new WebSocket(`${syncUrl}/${note.id}?ticket=${reusedTicket}`);
    await new Promise<void>((resolve) => second.on("open", () => resolve()));
    second.close();
    await vi.waitFor(() => expect(app.sync.hasDocument(note.id)).toBe(false));

    expect(await closeDetails(`${syncUrl}/${note.id}?ticket=${reusedTicket}`)).toEqual({
      code: 4401,
      reason: "unauthorized",
    });
    expect(app.sync.hasDocument(note.id)).toBe(false);
  });

  it("closes with 4401 for a ticket issued for another note", async () => {
    const note = await openNote("private");
    const other = await openNote("other");

    expect(await closeDetails(`${syncUrl}/${note.id}?ticket=${await ticketFor(other.id)}`)).toEqual({
      code: 4401,
      reason: "unauthorized",
    });
    expect(app.sync.hasDocument(note.id)).toBe(false);
  });

  it("closes with 4401 when the ticket has expired", async () => {
    const note = await openNote("private");
    const ticket = await ticketFor(note.id);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 30_000);

    expect(await closeDetails(`${syncUrl}/${note.id}?ticket=${ticket}`)).toEqual({
      code: 4401,
      reason: "unauthorized",
    });
    expect(app.sync.hasDocument(note.id)).toBe(false);
  });

  it("gives the same 4401 close for a note that does not exist when the ticket is invalid", async () => {
    const missingId = "44444444-4444-4444-8444-444444444444";
    expect(await closeDetails(`${syncUrl}/${missingId}?ticket=made-up`)).toEqual({
      code: 4401,
      reason: "unauthorized",
    });
    expect(app.sync.hasDocument(missingId)).toBe(false);
  });

  it("closes with 4404 for a valid ticket once its note is gone, without loading it", async () => {
    const note = await openNote("deleted");
    const ticket = await ticketFor(note.id);
    await app.db.execute(sql`DELETE FROM nodes WHERE id = ${note.id}`);

    expect(await closeDetails(`${syncUrl}/${note.id}?ticket=${ticket}`)).toEqual({
      code: 4404,
      reason: "note_not_found",
    });
    expect(app.sync.hasDocument(note.id)).toBe(false);
  });

  it("closes with 4403 for read-only and 4404 for none when a valid ticket loses write permission, without loading it", async () => {
    const aliceCookie = await signUp("Alice");
    const treasureRes = await app.inject({
      method: "POST",
      url: "/api/nodes",
      payload: { parentId: null, name: "Work", isFolder: true },
      headers: { cookie: aliceCookie },
    });
    const treasureId = treasureRes.json<VaultNode>().id;
    const noteRes = await app.inject({
      method: "POST",
      url: "/api/nodes",
      payload: { parentId: treasureId, name: "Plan", isFolder: false },
      headers: { cookie: aliceCookie },
    });
    const noteId = noteRes.json<VaultNode>().id;

    // Make the note public_write so an anonymous viewer can obtain tickets, then downgrade access.
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasureId}/access`,
      payload: { mode: "public_write" },
      headers: { cookie: aliceCookie },
    });
    const readTicket = await ticketFor(noteId);
    const noneTicket = await ticketFor(noteId);

    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasureId}/access`,
      payload: { mode: "public_read" },
      headers: { cookie: aliceCookie },
    });
    expect(await rejectDetails(`${syncUrl}/${noteId}?ticket=${readTicket}`)).toEqual({
      code: 4403,
      reason: "forbidden",
      messages: 0,
    });
    expect(app.sync.hasDocument(noteId)).toBe(false);

    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasureId}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    expect(await rejectDetails(`${syncUrl}/${noteId}?ticket=${noneTicket}`)).toEqual({
      code: 4404,
      reason: "note_not_found",
      messages: 0,
    });
    expect(app.sync.hasDocument(noteId)).toBe(false);
  });

  it("matches missing and hidden notes on WebSocket close, messages, and ticket errors (private, with secret, and inherited)", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");
    const carolCookie = await signUp("Carol");

    const createNode = async (parentId: string | null, name: string, isFolder: boolean) => {
      const res = await app.inject({
        method: "POST",
        url: "/api/nodes",
        payload: { parentId, name, isFolder },
        headers: { cookie: aliceCookie },
      });
      return res.json<VaultNode>();
    };

    const privateNote = await createNode(null, "Private", false);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateNote.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateNote.id}/access/allowlists/write/Bob`,
      headers: { cookie: aliceCookie },
    });

    const secretNote = await createNode(null, "WithSecret", false);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretNote.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretNote.id}/access/secrets/write`,
      payload: { secret: "top-secret-passphrase" },
      headers: { cookie: aliceCookie },
    });

    const privateFolder = await createNode(null, "HiddenFolder", true);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateFolder.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    const inheritedNote = await createNode(privateFolder.id, "Nested", false);

    const missingId = "44444444-4444-4444-8444-444444444444";
    const targets = [missingId, privateNote.id, secretNote.id, inheritedNote.id];
    const invalidGrantCookie = `${GRANT_COOKIE_NAME}=bad.token`;
    const staleGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretNote.id,
      level: "write",
      secretId: "99999999-9999-4999-8999-999999999999",
    })}`;
    const otherNodeGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: missingId,
      level: "write",
      secretId: "88888888-8888-4888-8888-888888888888",
    })}`;

    for (const headers of [
      undefined,
      { cookie: carolCookie },
      { cookie: invalidGrantCookie },
      { cookie: staleGrantCookie },
      { cookie: otherNodeGrantCookie },
    ]) {
      const missingValid = await rejectDetails(
        `${syncUrl}/${missingId}?ticket=${app.syncTickets.issue(missingId).ticket}`,
        headers,
      );
      expect(missingValid).toEqual({ code: 4404, reason: "note_not_found", messages: 0 });

      for (const hiddenId of targets.slice(1)) {
        const hiddenValid = await rejectDetails(
          `${syncUrl}/${hiddenId}?ticket=${app.syncTickets.issue(hiddenId).ticket}`,
          headers,
        );
        expect(hiddenValid).toEqual(missingValid);
        expect(app.sync.hasDocument(hiddenId)).toBe(false);

        const otherId = hiddenId === privateNote.id ? secretNote.id : privateNote.id;
        const otherNoteTicket = app.syncTickets.issue(otherId).ticket;
        expect(await rejectDetails(`${syncUrl}/${hiddenId}?ticket=${otherNoteTicket}`, headers)).toEqual({
          code: 4401,
          reason: "unauthorized",
          messages: 0,
        });
        expect(await rejectDetails(`${syncUrl}/${hiddenId}?ticket=made-up`, headers)).toEqual({
          code: 4401,
          reason: "unauthorized",
          messages: 0,
        });
      }

      const otherForMissing = app.syncTickets.issue(privateNote.id).ticket;
      expect(await rejectDetails(`${syncUrl}/${missingId}?ticket=${otherForMissing}`, headers)).toEqual({
        code: 4401,
        reason: "unauthorized",
        messages: 0,
      });
    }

    // Owner and write allowlist still connect and sync.
    const ownerClient = await connect(privateNote.id, aliceCookie);
    const bobClient = await connect(privateNote.id, bobCookie);
    ownerClient.text.insert(0, "hello ");
    await vi.waitFor(() => expect(bobClient.text.toString()).toBe("hello "));
    bobClient.text.insert(6, "world");
    await vi.waitFor(() => expect(ownerClient.text.toString()).toBe("hello world"));

    // Valid write grant cookies unlock WebSocket sync for secretNote and inheritedNote under a secret folder.
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateFolder.id}/access/secrets/write`,
      payload: { secret: "folder-write-passphrase" },
      headers: { cookie: aliceCookie },
    });
    const secretRows = await app.db.select().from(nodeSecrets);
    const noteSecretRow = secretRows.find((r) => r.nodeId === secretNote.id)!;
    const folderSecretRow = secretRows.find((r) => r.nodeId === privateFolder.id)!;

    const secretGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretNote.id,
      level: "write",
      secretId: noteSecretRow.secretId,
    })}`;
    const folderGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: privateFolder.id,
      level: "write",
      secretId: folderSecretRow.secretId,
    })}`;

    const secretOwner = await connect(secretNote.id, aliceCookie);
    const secretGuest = await connect(secretNote.id, secretGrantCookie);
    secretGuest.text.insert(0, "via-secret ");
    await vi.waitFor(() => expect(secretOwner.text.toString()).toBe("via-secret "));

    const inheritedOwner = await connect(inheritedNote.id, aliceCookie);
    const inheritedGuest = await connect(inheritedNote.id, folderGrantCookie);
    inheritedGuest.text.insert(0, "via-folder-secret");
    await vi.waitFor(() => expect(inheritedOwner.text.toString()).toBe("via-folder-secret"));

    // Read grant on a private note does NOT unlock sync-ticket (404) or WebSocket (4403 forbidden).
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateNote.id}/access/secrets/read`,
      payload: { secret: "private-read-secret" },
      headers: { cookie: aliceCookie },
    });
    const [readSecretRow] = await app.db
      .select()
      .from(nodeSecrets)
      .where(sql`${nodeSecrets.nodeId} = ${privateNote.id} AND ${nodeSecrets.level} = 'read'`);
    const readGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: privateNote.id,
      level: "read",
      secretId: readSecretRow!.secretId,
    })}`;
    const readTicketRes = await app.inject({
      method: "POST",
      url: `/api/notes/${privateNote.id}/sync-ticket`,
      headers: { cookie: readGrantCookie },
    });
    expect(readTicketRes.statusCode).toBe(404);
    expect(
      await rejectDetails(`${syncUrl}/${privateNote.id}?ticket=${app.syncTickets.issue(privateNote.id).ticket}`, {
        cookie: readGrantCookie,
      }),
    ).toEqual({ code: 4403, reason: "forbidden", messages: 0 });

    // Write grant on node A (secretNote) does NOT grant access to node B (privateNote).
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/notes/${privateNote.id}/sync-ticket`,
          headers: { cookie: secretGrantCookie },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      await rejectDetails(`${syncUrl}/${privateNote.id}?ticket=${app.syncTickets.issue(privateNote.id).ticket}`, {
        cookie: secretGrantCookie,
      }),
    ).toEqual({ code: 4404, reason: "note_not_found", messages: 0 });

    // Write grant on a public_read note unlocks sync-ticket and WebSocket editing.
    const publicReadNote = await createNode(null, "PublicReadNote", false);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${publicReadNote.id}/access`,
      payload: { mode: "public_read" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${publicReadNote.id}/access/secrets/write`,
      payload: { secret: "pub-write-secret" },
      headers: { cookie: aliceCookie },
    });
    const [pubWriteRow] = await app.db
      .select()
      .from(nodeSecrets)
      .where(sql`${nodeSecrets.nodeId} = ${publicReadNote.id}`);
    const pubWriteCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: publicReadNote.id,
      level: "write",
      secretId: pubWriteRow!.secretId,
    })}`;
    const pubOwner = await connect(publicReadNote.id, aliceCookie);
    const pubGuest = await connect(publicReadNote.id, pubWriteCookie);
    pubGuest.text.insert(0, "unlocked-public-edit");
    await vi.waitFor(() => expect(pubOwner.text.toString()).toBe("unlocked-public-edit"));
  });

  it("refuses an id that is not a UUID before the upgrade with 400", async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const socket = new WebSocket(`${syncUrl}/not-a-uuid?ticket=made-up`);
      socket.on("unexpected-response", (_request, response) => {
        resolve(response.statusCode ?? 0);
        socket.terminate();
      });
      socket.on("open", () => {
        socket.terminate();
        reject(new Error("Expected HTTP 400 before upgrade"));
      });
      socket.on("error", (error) => {
        if (!error.message.startsWith("Unexpected server response")) reject(error);
      });
    });
    expect(status).toBe(400);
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
