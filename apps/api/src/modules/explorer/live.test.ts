import type { AccessMode, ExplorerLiveServerMessage, VaultNode } from "@diamomd/shared/vaults";
import { Forbidden, MessageTooBig } from "@diamomd/sync";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { buildApp } from "../../app.js";
import { nodeSecrets } from "../../db/schema.js";
import { GRANT_COOKIE_NAME, signGrant } from "../access/grants.js";
import { ExplorerLiveHub } from "./hub.js";

let app: Awaited<ReturnType<typeof buildApp>>;
let liveUrl: string;
const hub = new ExplorerLiveHub({ coalesceMs: 0 });
const openSockets: WebSocket[] = [];

beforeAll(async () => {
  app = await buildApp({ explorerLive: hub });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address();
  if (address === null || typeof address === "string") throw new Error("Expected a TCP address");
  liveUrl = `ws://127.0.0.1:${address.port}/api/explorer/live`;
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
});

afterEach(() => {
  for (const ws of openSockets.splice(0)) {
    ws.terminate();
  }
});

async function signUp(username: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    payload: { email: `${username.toLowerCase()}@example.com`, username, name: username, password: "abcdefg1" },
  });
  expect(response.statusCode).toBe(200);
  return String(response.headers["set-cookie"]).split(";")[0]!;
}

async function createOwnedNode(parentId: string | null, name: string, isFolder: boolean, cookie: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/nodes",
    payload: { parentId, name, isFolder },
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return response.json<VaultNode>();
}

async function setMode(nodeId: string, mode: AccessMode, cookie: string) {
  const res = await app.inject({
    method: "PUT",
    url: `/api/nodes/${nodeId}/access`,
    payload: { mode },
    headers: { cookie },
  });
  expect(res.statusCode).toBe(200);
}

async function setSecret(nodeId: string, level: "read" | "write", secret: string, cookie: string) {
  const res = await app.inject({
    method: "PUT",
    url: `/api/nodes/${nodeId}/access/secrets/${level}`,
    payload: { secret },
    headers: { cookie },
  });
  expect(res.statusCode).toBe(204);
}

function connectLive(cookie?: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(liveUrl, cookie ? { headers: { cookie } } : undefined);
    openSockets.push(ws);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

function nextMessage(ws: WebSocket): Promise<ExplorerLiveServerMessage> {
  return new Promise((resolve, reject) => {
    ws.once("message", (data) => {
      resolve(JSON.parse(String(data)) as ExplorerLiveServerMessage);
    });
    ws.once("error", reject);
  });
}

function nextClose(ws: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve) => {
    ws.once("close", (code, reason) => resolve({ code, reason: reason.toString("utf8") }));
  });
}

async function captureQueries<T>(fn: () => Promise<T>) {
  const queries: string[] = [];
  const originalExecute = app.db.execute.bind(app.db);
  const spy = vi.spyOn(app.db, "execute").mockImplementation(((query: Parameters<typeof originalExecute>[0]) => {
    queries.push(String(query));
    return originalExecute(query);
  }) as typeof app.db.execute);
  try {
    const result = await fn();
    return { result, queries };
  } finally {
    spy.mockRestore();
  }
}

describe("GET /api/explorer/live", () => {
  it("delivers children_changed to authorized subscribers only and cleans up on close", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");

    const vault = await createOwnedNode(null, "Work", true, aliceCookie);
    const publicFolder = await createOwnedNode(vault.id, "PublicDir", true, aliceCookie);
    const privateFolder = await createOwnedNode(vault.id, "PrivateDir", true, aliceCookie);
    await setMode(privateFolder.id, "private", aliceCookie);

    const wsBob = await connectLive(bobCookie);
    const ack1 = nextMessage(wsBob);
    wsBob.send(JSON.stringify({ type: "subscribe", nodeId: publicFolder.id }));
    expect(await ack1).toEqual({ type: "subscribed", nodeId: publicFolder.id });

    // Unauthorized subscribe returns the exact same ack but does not register
    const ack2 = nextMessage(wsBob);
    wsBob.send(JSON.stringify({ type: "subscribe", nodeId: privateFolder.id }));
    expect(await ack2).toEqual({ type: "subscribed", nodeId: privateFolder.id });
    expect(hub.getSubscriberCount(publicFolder.id)).toBe(1);
    expect(hub.getSubscriberCount(privateFolder.id)).toBe(0);

    // Emit on privateFolder: Bob receives nothing; emit on publicFolder: Bob receives children_changed
    const eventPromise = nextMessage(wsBob);
    hub.notifyChildrenChanged(privateFolder.id);
    hub.notifyChildrenChanged(publicFolder.id);
    expect(await eventPromise).toEqual({ type: "children_changed", nodeId: publicFolder.id });

    // Closing the socket removes subscriptions
    const closed = nextClose(wsBob);
    wsBob.close();
    await closed;
    await new Promise((r) => setTimeout(r, 20));
    expect(hub.getSubscriberCount(publicFolder.id)).toBe(0);
  });

  it("enforces P7 parity on subscribe across missing, anonymous, private, and ungranted secret nodes, and honors grants", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");

    const vault = await createOwnedNode(null, "Vault", true, aliceCookie);
    const privateFolder = await createOwnedNode(vault.id, "Private", true, aliceCookie);
    await setMode(privateFolder.id, "private", aliceCookie);

    const secretFolder = await createOwnedNode(vault.id, "Secret", true, aliceCookie);
    await setMode(secretFolder.id, "private", aliceCookie);
    await setSecret(secretFolder.id, "read", "secret-123", aliceCookie);

    const anonVault = await app.inject({ method: "POST", url: "/api/vaults/open", payload: { name: "Anon" } });
    const anonVaultId = anonVault.json<{ id: string }>().id;
    const missingId = "33333333-3333-4333-8333-333333333333";

    const wsBob = await connectLive(bobCookie);
    const responses: Array<{ nodeId: string; msg: ExplorerLiveServerMessage; queries: number }> = [];

    for (const nodeId of [missingId, anonVaultId, privateFolder.id, secretFolder.id]) {
      const { result: msg, queries } = await captureQueries(async () => {
        const p = nextMessage(wsBob);
        wsBob.send(JSON.stringify({ type: "subscribe", nodeId }));
        return p;
      });
      responses.push({ nodeId, msg, queries: queries.length });
    }

    for (const r of responses) {
      expect(r.msg).toEqual({ type: "subscribed", nodeId: r.nodeId });
      expect(r.queries).toBe(responses[0]!.queries);
      expect(hub.getSubscriberCount(r.nodeId)).toBe(0);
    }

    // With a valid grant cookie, subscribing to secretFolder succeeds and receives events
    const [secretRow] = await app.db.select().from(nodeSecrets);
    const grantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretFolder.id,
      level: "read",
      secretId: secretRow!.secretId,
    })}`;
    const wsGranted = await connectLive(`${bobCookie}; ${grantCookie}`);
    const ack = nextMessage(wsGranted);
    wsGranted.send(JSON.stringify({ type: "subscribe", nodeId: secretFolder.id }));
    expect(await ack).toEqual({ type: "subscribed", nodeId: secretFolder.id });
    expect(hub.getSubscriberCount(secretFolder.id)).toBe(1);

    const ev = nextMessage(wsGranted);
    hub.notifyChildrenChanged(secretFolder.id);
    expect(await ev).toEqual({ type: "children_changed", nodeId: secretFolder.id });
  });

  it("closes the WebSocket with permanent codes on malformed or oversized messages", async () => {
    const ws1 = await connectLive();
    const closed1 = nextClose(ws1);
    ws1.send("not-json");
    expect((await closed1).code).toBe(Forbidden.code);

    const ws2 = await connectLive();
    const closed2 = nextClose(ws2);
    ws2.send("x".repeat(5000));
    expect((await closed2).code).toBe(MessageTooBig.code);
  });
});
