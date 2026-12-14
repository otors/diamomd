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

  it("enforces P7 parity on subscribe across missing, private, and ungranted secret nodes, accepts anonymous nodes with same parity, and honors grants", async () => {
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

    for (const nodeId of [missingId, privateFolder.id, secretFolder.id]) {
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

    // Anonymous vault node uses the exact same query count and response, and registers the subscription.
    const { result: anonMsg, queries: anonQueries } = await captureQueries(async () => {
      const p = nextMessage(wsBob);
      wsBob.send(JSON.stringify({ type: "subscribe", nodeId: anonVaultId }));
      return p;
    });
    expect(anonMsg).toEqual({ type: "subscribed", nodeId: anonVaultId });
    expect(anonQueries.length).toBe(responses[0]!.queries);
    expect(hub.getSubscriberCount(anonVaultId)).toBe(1);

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

  it("notifies parent subscribers on POST /nodes without duplicates or cross-treasure leaks", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");

    const vault1 = await createOwnedNode(null, "VaultOne", true, aliceCookie);
    const dir1 = await createOwnedNode(vault1.id, "DirOne", true, aliceCookie);
    const vault2 = await createOwnedNode(null, "VaultTwo", true, aliceCookie);
    const dir2 = await createOwnedNode(vault2.id, "DirTwo", true, aliceCookie);

    const wsAlice = await connectLive(aliceCookie);
    const wsBob = await connectLive(bobCookie);
    const wsOtherTreasure = await connectLive(bobCookie);

    for (const [ws, nodeId] of [
      [wsAlice, dir1.id],
      [wsBob, dir1.id],
      [wsOtherTreasure, dir2.id],
    ] as const) {
      const ack = nextMessage(ws);
      ws.send(JSON.stringify({ type: "subscribe", nodeId }));
      expect(await ack).toEqual({ type: "subscribed", nodeId });
    }

    const aliceEvents: ExplorerLiveServerMessage[] = [];
    const bobEvents: ExplorerLiveServerMessage[] = [];
    const otherEvents: ExplorerLiveServerMessage[] = [];
    wsAlice.on("message", (d) => aliceEvents.push(JSON.parse(String(d)) as ExplorerLiveServerMessage));
    wsBob.on("message", (d) => bobEvents.push(JSON.parse(String(d)) as ExplorerLiveServerMessage));
    wsOtherTreasure.on("message", (d) => otherEvents.push(JSON.parse(String(d)) as ExplorerLiveServerMessage));

    await createOwnedNode(dir1.id, "BrandNewNote", false, aliceCookie);
    await new Promise((r) => setTimeout(r, 30));

    expect(aliceEvents).toEqual([{ type: "children_changed", nodeId: dir1.id }]);
    expect(bobEvents).toEqual([{ type: "children_changed", nodeId: dir1.id }]);
    expect(otherEvents).toEqual([]);
  });

  it("reauthorizes entire subtree and notifies parent and remaining subscribers on P9 access changes", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");
    const carolCookie = await signUp("Carol");

    const vault = await createOwnedNode(null, "Root", true, aliceCookie);
    const midDir = await createOwnedNode(vault.id, "MidDir", true, aliceCookie);
    const childDir = await createOwnedNode(midDir.id, "ChildDir", true, aliceCookie);
    const grandchildDir = await createOwnedNode(childDir.id, "GrandchildDir", true, aliceCookie);

    const wsAlice = await connectLive(aliceCookie);
    const wsBob = await connectLive(bobCookie);
    const wsCarol = await connectLive(carolCookie);

    // Subscribe Alice and Bob to vault, midDir, and grandchildDir; Carol to grandchildDir
    for (const [ws, nodeId] of [
      [wsAlice, vault.id],
      [wsAlice, midDir.id],
      [wsAlice, grandchildDir.id],
      [wsBob, vault.id],
      [wsBob, midDir.id],
      [wsBob, grandchildDir.id],
      [wsCarol, grandchildDir.id],
    ] as const) {
      const ack = nextMessage(ws);
      ws.send(JSON.stringify({ type: "subscribe", nodeId }));
      expect(await ack).toEqual({ type: "subscribed", nodeId });
    }

    const aliceEvents: ExplorerLiveServerMessage[] = [];
    const bobEvents: ExplorerLiveServerMessage[] = [];
    const carolEvents: ExplorerLiveServerMessage[] = [];
    wsAlice.on("message", (d) => aliceEvents.push(JSON.parse(String(d)) as ExplorerLiveServerMessage));
    wsBob.on("message", (d) => bobEvents.push(JSON.parse(String(d)) as ExplorerLiveServerMessage));
    wsCarol.on("message", (d) => carolEvents.push(JSON.parse(String(d)) as ExplorerLiveServerMessage));

    // Make midDir private: Bob and Carol receive one final children_changed for each subscribed subtree node
    // so they refetch and see 404/empty, then lose those subscriptions and receive no further events.
    // Parent (vault) still notifies Bob and Alice.
    await setMode(midDir.id, "private", aliceCookie);
    await new Promise((r) => setTimeout(r, 30));

    expect(hub.getSubscriberCount(midDir.id)).toBe(1);
    expect(hub.getSubscriberCount(grandchildDir.id)).toBe(1);
    expect(aliceEvents).toEqual(
      expect.arrayContaining([
        { type: "children_changed", nodeId: vault.id },
        { type: "children_changed", nodeId: midDir.id },
        { type: "children_changed", nodeId: grandchildDir.id },
      ]),
    );
    expect(bobEvents).toEqual(
      expect.arrayContaining([
        { type: "children_changed", nodeId: vault.id },
        { type: "children_changed", nodeId: midDir.id },
        { type: "children_changed", nodeId: grandchildDir.id },
      ]),
    );
    expect(carolEvents).toEqual([{ type: "children_changed", nodeId: grandchildDir.id }]);

    // Subsequent mutations inside midDir/grandchildDir must NOT notify Bob or Carol anymore.
    bobEvents.length = 0;
    carolEvents.length = 0;
    await createOwnedNode(midDir.id, "HiddenAfterRevoke", false, aliceCookie);
    await createOwnedNode(grandchildDir.id, "GrandchildHidden", false, aliceCookie);
    await new Promise((r) => setTimeout(r, 30));
    expect(bobEvents).toEqual([]);
    expect(carolEvents).toEqual([]);

    // Allowlist Bob on midDir, add/remove secret, and clear mode back to inherited
    aliceEvents.length = 0;
    const allowRes = await app.inject({
      method: "PUT",
      url: `/api/nodes/${midDir.id}/access/allowlists/read/Bob`,
      headers: { cookie: aliceCookie },
    });
    expect(allowRes.statusCode).toBe(204);
    await setSecret(midDir.id, "read", "mid-secret-123", aliceCookie);
    const delSecretRes = await app.inject({
      method: "DELETE",
      url: `/api/nodes/${midDir.id}/access/secrets/read`,
      headers: { cookie: aliceCookie },
    });
    expect(delSecretRes.statusCode).toBe(204);
    const clearRes = await app.inject({
      method: "DELETE",
      url: `/api/nodes/${midDir.id}/access`,
      headers: { cookie: aliceCookie },
    });
    expect(clearRes.statusCode).toBe(204);
    await new Promise((r) => setTimeout(r, 30));

    expect(aliceEvents.some((e) => e.nodeId === midDir.id)).toBe(true);
    expect(aliceEvents.some((e) => e.nodeId === vault.id)).toBe(true);
  });

  it("still succeeds HTTP mutations when live explorer notification throws", async () => {
    const aliceCookie = await signUp("Alice");
    const vault = await createOwnedNode(null, "Resilient", true, aliceCookie);
    const spy = vi.spyOn(hub, "notifyChildrenChanged").mockImplementation(() => {
      throw new Error("simulated hub failure");
    });

    try {
      const created = await createOwnedNode(vault.id, "StillCreated", false, aliceCookie);
      expect(created.displayName).toBe("StillCreated");

      await setMode(created.id, "private", aliceCookie);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("GET /api/explorer/live (real server without mocked hub)", () => {
  let realApp: Awaited<ReturnType<typeof buildApp>>;
  let baseHttp: string;
  let baseWs: string;
  const realSockets: WebSocket[] = [];

  beforeAll(async () => {
    realApp = await buildApp();
    await realApp.listen({ port: 0, host: "127.0.0.1" });
    const address = realApp.server.address();
    if (address === null || typeof address === "string") throw new Error("Expected a TCP address");
    baseHttp = `http://127.0.0.1:${address.port}/api`;
    baseWs = `ws://127.0.0.1:${address.port}/api/explorer/live`;
  });

  afterAll(async () => {
    for (const ws of realSockets.splice(0)) ws.terminate();
    await realApp.close();
  });

  beforeEach(async () => {
    await realApp.db.execute(sql`TRUNCATE users, nodes CASCADE`);
  });

  afterEach(() => {
    for (const ws of realSockets.splice(0)) ws.terminate();
  });

  async function realSignUp(username: string) {
    const res = await fetch(`${baseHttp}/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:5173" },
      body: JSON.stringify({
        email: `${username.toLowerCase()}@example.com`,
        username,
        name: username,
        password: "abcdefg1",
      }),
    });
    expect(res.status).toBe(200);
    return String(res.headers.get("set-cookie")).split(";")[0]!;
  }

  function realConnect(cookie?: string): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(baseWs, cookie ? { headers: { cookie } } : undefined);
      realSockets.push(ws);
      ws.once("open", () => resolve(ws));
      ws.once("error", reject);
    });
  }

  it("notifies another client on the same owned Treasure over real HTTP + WS and updates children list", async () => {
    const aliceCookie = await realSignUp("AliceReal");
    const bobCookie = await realSignUp("BobReal");

    const vaultRes = await fetch(`${baseHttp}/nodes`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: aliceCookie },
      body: JSON.stringify({ parentId: null, name: "LiveTreasure", isFolder: true }),
    });
    expect(vaultRes.status).toBe(200);
    const vault = (await vaultRes.json()) as VaultNode;

    const wsAlice = await realConnect(aliceCookie);
    const wsBob = await realConnect(bobCookie);

    const ackA = nextMessage(wsAlice);
    wsAlice.send(JSON.stringify({ type: "subscribe", nodeId: vault.id }));
    expect(await ackA).toEqual({ type: "subscribed", nodeId: vault.id });

    const ackB = nextMessage(wsBob);
    wsBob.send(JSON.stringify({ type: "subscribe", nodeId: vault.id }));
    expect(await ackB).toEqual({ type: "subscribed", nodeId: vault.id });

    const bobEvent = nextMessage(wsBob);

    const createRes = await fetch(`${baseHttp}/nodes`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: aliceCookie },
      body: JSON.stringify({ parentId: vault.id, name: "SharedNote", isFolder: false }),
    });
    expect(createRes.status).toBe(200);

    expect(await bobEvent).toEqual({ type: "children_changed", nodeId: vault.id });

    const childrenRes = await fetch(`${baseHttp}/nodes/${vault.id}/children`, {
      headers: { cookie: bobCookie },
    });
    expect(childrenRes.status).toBe(200);
    const { nodes: children } = (await childrenRes.json()) as { nodes: VaultNode[] };
    expect(children.map((n) => n.displayName)).toEqual(["SharedNote"]);
  });

  it("notifies another client in the same anonymous vault on note and folder creation over real HTTP + WS", async () => {
    const openRes = await fetch(`${baseHttp}/vaults/open`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "AnonLive" }),
    });
    expect(openRes.status).toBe(200);
    const anonVault = (await openRes.json()) as { id: string };

    const ws1 = await realConnect();
    const ws2 = await realConnect();

    const ack1 = nextMessage(ws1);
    ws1.send(JSON.stringify({ type: "subscribe", nodeId: anonVault.id }));
    expect(await ack1).toEqual({ type: "subscribed", nodeId: anonVault.id });

    const ack2 = nextMessage(ws2);
    ws2.send(JSON.stringify({ type: "subscribe", nodeId: anonVault.id }));
    expect(await ack2).toEqual({ type: "subscribed", nodeId: anonVault.id });

    const evNote = nextMessage(ws2);
    const createNoteRes = await fetch(`${baseHttp}/vaults/${anonVault.id}/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "AnonNote" }),
    });
    expect(createNoteRes.status).toBe(200);
    expect(await evNote).toEqual({ type: "children_changed", nodeId: anonVault.id });

    const listRes = await fetch(`${baseHttp}/vaults/${anonVault.id}/nodes`);
    expect(listRes.status).toBe(200);
    const { nodes: afterNote } = (await listRes.json()) as { nodes: VaultNode[] };
    expect(afterNote.map((n) => n.displayName)).toEqual(["AnonNote"]);

    const evFolder = nextMessage(ws2);
    const createFolderRes = await fetch(`${baseHttp}/vaults/${anonVault.id}/folders`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "AnonFolder" }),
    });
    expect(createFolderRes.status).toBe(200);
    expect(await evFolder).toEqual({ type: "children_changed", nodeId: anonVault.id });

    const listRes2 = await fetch(`${baseHttp}/vaults/${anonVault.id}/nodes`);
    expect(listRes2.status).toBe(200);
    const { nodes: afterFolder } = (await listRes2.json()) as { nodes: VaultNode[] };
    expect(afterFolder.map((n) => n.displayName)).toEqual(["AnonFolder", "AnonNote"]);
  });
});
