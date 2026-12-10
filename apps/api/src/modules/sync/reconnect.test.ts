import { API_PREFIX } from "@diamomd/shared";
import type { OpenNoteResponse, SyncTicketResponse } from "@diamomd/shared/notes";
import { SyncServer } from "@diamomd/sync";
import websocket from "@fastify/websocket";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "@fastify/type-provider-zod";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import Fastify from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { buildApp } from "../../app.js";
import { BODY_LIMIT_BYTES } from "../../config/constants.js";
import type { DrizzleDatabase } from "../../db/client.js";
import relations from "../../db/relations.js";
import { TEST_DATABASE_URL } from "../../test/database-url.js";
import { createNotePersistence } from "./persistence.js";
import { syncRoutes } from "./routes.js";
import { SyncTicketStore } from "./tickets.js";

type BaseUrls = { httpUrl: string; wsUrl: string };
type PermanentError = "unauthorized" | "forbidden" | "not_found";

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  return haystack.split(needle).length - 1;
}

describe("sync reconnect & resync", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let baseUrls: BaseUrls;
  const extraApps: Array<{ close: () => Promise<unknown> }> = [];
  const cleanups: Array<() => void> = [];

  beforeAll(async () => {
    app = await buildApp();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address();
    if (address === null || typeof address === "string") throw new Error("Expected a TCP address");
    baseUrls = {
      httpUrl: `http://127.0.0.1:${address.port}${API_PREFIX}`,
      wsUrl: `ws://127.0.0.1:${address.port}${API_PREFIX}`,
    };
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
  });

  afterEach(async () => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    while (extraApps.length > 0) {
      const extra = extraApps.pop();
      if (extra) await extra.close();
    }
  });

  async function startIsolatedSyncServer(idleTimeoutMs = 30_000) {
    const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
    const db = drizzle({ client: pool, relations }) as unknown as DrizzleDatabase;

    const server = Fastify({ logger: false, bodyLimit: BODY_LIMIT_BYTES }).withTypeProvider<ZodTypeProvider>();
    server.setValidatorCompiler(validatorCompiler);
    server.setSerializerCompiler(serializerCompiler);
    server.decorate("db", db);
    server.decorate(
      "sync",
      new SyncServer({
        persistence: createNotePersistence(db),
        idleTimeoutMs,
      }),
    );
    server.decorate("syncTickets", new SyncTicketStore());

    await server.register(websocket, {
      options: { maxPayload: BODY_LIMIT_BYTES },
      preClose: async () => {
        await server.sync.destroy();
        for (const client of server.websocketServer.clients) client.terminate();
      },
    });
    server.addHook("onClose", async () => {
      await pool.end();
    });
    await server.register(syncRoutes, { prefix: API_PREFIX });
    await server.listen({ port: 0, host: "127.0.0.1" });

    const addr = server.server.address();
    if (addr === null || typeof addr === "string") throw new Error("Expected a TCP address");
    const urls: BaseUrls = {
      httpUrl: `http://127.0.0.1:${addr.port}${API_PREFIX}`,
      wsUrl: `ws://127.0.0.1:${addr.port}${API_PREFIX}`,
    };

    const close = async () => {
      server.server.closeIdleConnections();
      await server.close();
    };
    const tracked = { close };
    extraApps.push(tracked);

    return {
      urls,
      close: async () => {
        const idx = extraApps.indexOf(tracked);
        if (idx !== -1) extraApps.splice(idx, 1);
        await close();
      },
    };
  }

  async function openNote(path: string): Promise<OpenNoteResponse> {
    const res = await fetch(`${baseUrls.httpUrl}/notes/anonymous/open`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as OpenNoteResponse;
  }

  async function connectClient(noteId: string, getUrls: () => BaseUrls = () => baseUrls) {
    const doc = new Y.Doc();
    const text = doc.getText("content");
    let destroyed = false;
    let offlineHold = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let permanentError: PermanentError | null = null;
    let ticketRequests = 0;
    const closeCodes: Array<number | undefined> = [];

    const fetchTicket = async (): Promise<string> => {
      ticketRequests += 1;
      const res = await fetch(`${getUrls().httpUrl}/notes/${noteId}/sync-ticket`, { method: "POST" });
      if (!res.ok) {
        const err = new Error(`Ticket failed with ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      const data = (await res.json()) as SyncTicketResponse;
      return data.ticket;
    };

    const initialTicket = await fetchTicket();
    const provider = new WebsocketProvider(`${getUrls().wsUrl}/sync`, noteId, doc, {
      params: { ticket: initialTicket },
      WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
      disableBc: true,
      shouldReconnect: () => false,
      maxBackoffTime: 100,
    });

    const scheduleReconnect = () => {
      if (destroyed || offlineHold || permanentError || reconnectTimer !== null) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void reconnectNow();
      }, 20);
    };

    const reconnectNow = async () => {
      if (destroyed || offlineHold || permanentError) return;
      try {
        const nextTicket = await fetchTicket();
        if (destroyed || offlineHold || permanentError) return;
        provider.serverUrl = `${getUrls().wsUrl}/sync`;
        provider.params = { ...provider.params, ticket: nextTicket };
        provider.connect();
      } catch (error) {
        if (destroyed || offlineHold || permanentError) return;
        const status = (error as { status?: number }).status;
        if (status === 404 || status === 403 || status === 401) {
          permanentError = status === 404 ? "not_found" : status === 403 ? "forbidden" : "unauthorized";
          provider.shouldConnect = false;
          provider.disconnect();
          return;
        }
        scheduleReconnect();
      }
    };

    provider.on("connection-close", (event: CloseEvent | null) => {
      provider.shouldConnect = false;
      closeCodes.push(event?.code);
      if (destroyed || permanentError) return;
      if (event != null && event.code >= 4400 && event.code < 4500) {
        permanentError = event.code === 4404 ? "not_found" : event.code === 4403 ? "forbidden" : "unauthorized";
        provider.disconnect();
        return;
      }
      scheduleReconnect();
    });

    const cleanup = () => {
      destroyed = true;
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      provider.destroy();
      doc.destroy();
    };
    cleanups.push(cleanup);

    const waitSynced = () =>
      vi.waitFor(
        () => {
          expect(provider.synced).toBe(true);
        },
        { timeout: 5000 },
      );

    await waitSynced();

    return {
      doc,
      text,
      provider,
      closeCodes,
      get permanentError() {
        return permanentError;
      },
      get ticketRequests() {
        return ticketRequests;
      },
      dropAbruptly: (holdOffline = false) => {
        offlineHold = holdOffline;
        const ws = (provider as unknown as { ws: WebSocket | null }).ws;
        ws?.terminate();
      },
      resumeReconnect: () => {
        offlineHold = false;
        scheduleReconnect();
      },
      waitSynced,
      cleanup,
    };
  }

  it("1. merges offline edits from A and B on reconnect without loss or duplication", async () => {
    const note = await openNote("offline-merge");
    const a = await connectClient(note.id);
    const b = await connectClient(note.id);

    a.text.insert(0, "INIT ");
    await vi.waitFor(() => expect(b.text.toString()).toBe("INIT "));

    // Drop A's socket abruptly and hold reconnect while both edit independently.
    a.dropAbruptly(true);
    await vi.waitFor(() => expect(a.provider.wsconnected).toBe(false));

    a.text.insert(a.text.length, "AAA-offline ");
    b.text.insert(b.text.length, "BBB-online ");

    a.resumeReconnect();
    await a.waitSynced();

    await vi.waitFor(() => {
      expect(a.text.toString()).toBe(b.text.toString());
      expect(countOccurrences(a.text.toString(), "INIT ")).toBe(1);
      expect(countOccurrences(a.text.toString(), "AAA-offline ")).toBe(1);
      expect(countOccurrences(a.text.toString(), "BBB-online ")).toBe(1);
    });
  });

  it("2. survives 3 consecutive drops and reconnects without losing or duplicating tokens", async () => {
    const note = await openNote("multi-drop");
    const a = await connectClient(note.id);
    const b = await connectClient(note.id);

    for (let cycle = 1; cycle <= 3; cycle += 1) {
      a.dropAbruptly(true);
      await vi.waitFor(() => expect(a.provider.wsconnected).toBe(false));

      a.text.insert(a.text.length, `CYCLE-${cycle} `);
      a.resumeReconnect();
      await a.waitSynced();
    }

    await vi.waitFor(() => {
      expect(a.text.toString()).toBe(b.text.toString());
      for (let cycle = 1; cycle <= 3; cycle += 1) {
        expect(countOccurrences(a.text.toString(), `CYCLE-${cycle} `)).toBe(1);
      }
    });
    expect(a.ticketRequests).toBeGreaterThanOrEqual(4);
  });

  it("3. reconnects to a restarted server, reloads persisted state, and syncs new edits without duplication", async () => {
    const note = await openNote("server-restart");
    const server1 = await startIsolatedSyncServer();
    let activeUrls = server1.urls;

    const a = await connectClient(note.id, () => activeUrls);
    a.text.insert(0, "before-restart ");
    await vi.waitFor(() => expect(a.text.toString()).toBe("before-restart "));

    // Shut down server1 (flushes Yjs state to Postgres) while client A is connected.
    await server1.close();
    await vi.waitFor(() => expect(a.provider.wsconnected).toBe(false));
    expect(a.permanentError).toBeNull();

    // Boot server2 pointing at the same Postgres database.
    const server2 = await startIsolatedSyncServer();
    activeUrls = server2.urls;

    await a.waitSynced();
    expect(countOccurrences(a.text.toString(), "before-restart ")).toBe(1);

    a.text.insert(a.text.length, "after-restart");
    const b = await connectClient(note.id, () => activeUrls);

    await vi.waitFor(() => {
      expect(b.text.toString()).toBe(a.text.toString());
      expect(countOccurrences(b.text.toString(), "before-restart ")).toBe(1);
      expect(countOccurrences(b.text.toString(), "after-restart")).toBe(1);
    });
  });

  it("4. stops reconnecting permanently when the note is deleted", async () => {
    const note = await openNote("permanent-delete");
    const a = await connectClient(note.id);

    await app.db.execute(sql`DELETE FROM nodes WHERE id = ${note.id}`);
    a.dropAbruptly(false);

    await vi.waitFor(() => {
      expect(a.permanentError).toBe("not_found");
    });
    expect(a.provider.shouldConnect).toBe(false);

    const attemptsAtStop = a.ticketRequests;
    await vi.waitFor(() => expect(a.ticketRequests).toBe(attemptsAtStop));
    expect(a.ticketRequests).toBe(attemptsAtStop);
  });

  it("5. treats ConnectionTimeout (4208) as transient and reconnects with a new ticket", async () => {
    const note = await openNote("idle-timeout");
    const timeoutServer = await startIsolatedSyncServer(60);

    const a = await connectClient(note.id, () => timeoutServer.urls);

    await vi.waitFor(
      () => {
        expect(a.closeCodes).toContain(4208);
      },
      { timeout: 5000 },
    );

    expect(a.permanentError).toBeNull();
    await vi.waitFor(
      () => {
        expect(a.provider.synced).toBe(true);
        expect(a.ticketRequests).toBeGreaterThanOrEqual(2);
      },
      { timeout: 5000 },
    );
  });
});
