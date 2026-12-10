import type { AccessMode, AllowlistLevel, VaultNode } from "@diamomd/shared/vaults";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeAllowlistEntries } from "../../db/schema.js";
import { getNodeAccess } from "../access/service.js";

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
});

async function signUp(username: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    payload: { email: `${username.toLowerCase()}@example.com`, username, name: username, password: "abcdefg1" },
  });
  expect(response.statusCode).toBe(200);
  const cookie = String(response.headers["set-cookie"]).split(";")[0]!;
  return { id: response.json<{ user: { id: string } }>().user.id, cookie };
}

async function privateTreasure(cookie: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/nodes",
    payload: { parentId: null, name: "Work", isFolder: true },
    headers: { cookie },
  });
  const id = response.json<VaultNode>().id;
  await app.inject({
    method: "PUT",
    url: `/api/nodes/${id}/access`,
    payload: { mode: "private" },
    headers: { cookie },
  });
  return id;
}

const setMode = (nodeId: string, mode: AccessMode, cookie: string) =>
  app.inject({ method: "PUT", url: `/api/nodes/${nodeId}/access`, payload: { mode }, headers: { cookie } });

const allow = (nodeId: string, level: AllowlistLevel, username: string, cookie?: string) =>
  app.inject({
    method: "PUT",
    url: `/api/nodes/${nodeId}/access/allowlists/${level}/${username}`,
    headers: cookie ? { cookie } : {},
  });

const disallow = (nodeId: string, level: AllowlistLevel, username: string, cookie?: string) =>
  app.inject({
    method: "DELETE",
    url: `/api/nodes/${nodeId}/access/allowlists/${level}/${username}`,
    headers: cookie ? { cookie } : {},
  });

const entries = () =>
  app.db
    .select({
      nodeId: nodeAllowlistEntries.nodeId,
      userId: nodeAllowlistEntries.userId,
      level: nodeAllowlistEntries.level,
    })
    .from(nodeAllowlistEntries);

describe("PUT /nodes/:nodeId/access/allowlists/:level/:username", () => {
  it("stores the user's id, whatever the username's casing", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);

    const response = await allow(treasure, "read", "BOB", alice.cookie);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    expect(await entries()).toEqual([{ nodeId: treasure, userId: bob.id, level: "read" }]);
  });

  it("treats adding someone already on the list as done", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);
    await allow(treasure, "write", "bob", alice.cookie);

    expect((await allow(treasure, "write", "bob", alice.cookie)).statusCode).toBe(204);
    expect(await entries()).toHaveLength(1);
  });

  it("keeps a user on both lists", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);

    await allow(treasure, "read", "bob", alice.cookie);
    await allow(treasure, "write", "bob", alice.cookie);

    expect((await entries()).map((entry) => entry.level).sort()).toEqual(["read", "write"]);
  });

  it("refuses a username nobody has", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);

    const response = await allow(treasure, "read", "nobody-here", alice.cookie);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: "USER_NOT_FOUND" });
    expect(await entries()).toEqual([]);
  });

  it("refuses something that can't be a username", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);

    expect((await allow(treasure, "read", "-bob", alice.cookie)).statusCode).toBe(400);
  });

  it("needs the node's own access mode", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);
    await app.inject({ method: "DELETE", url: `/api/nodes/${treasure}/access`, headers: { cookie: alice.cookie } });

    const response = await allow(treasure, "read", "bob", alice.cookie);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: "ALLOWLIST_CONFLICT" });
  });

  it("takes only the read-write list on a public read-only node", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);
    await setMode(treasure, "public_read", alice.cookie);

    const readOnly = await allow(treasure, "read", "bob", alice.cookie);

    expect(readOnly.statusCode).toBe(409);
    expect(readOnly.json()).toMatchObject({ error: "ALLOWLIST_CONFLICT" });
    expect((await allow(treasure, "write", "bob", alice.cookie)).statusCode).toBe(204);
    expect(await entries()).toEqual([{ nodeId: treasure, userId: bob.id, level: "write" }]);
  });

  it("takes neither list on a public read-write node", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);
    await setMode(treasure, "public_write", alice.cookie);

    expect((await allow(treasure, "read", "bob", alice.cookie)).statusCode).toBe(409);
    expect((await allow(treasure, "write", "bob", alice.cookie)).statusCode).toBe(409);
    expect(await entries()).toEqual([]);
  });
});

describe("DELETE /nodes/:nodeId/access/allowlists/:level/:username", () => {
  it("removes the user from that list only", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);
    await allow(treasure, "read", "bob", alice.cookie);
    await allow(treasure, "write", "bob", alice.cookie);

    expect((await disallow(treasure, "write", "Bob", alice.cookie)).statusCode).toBe(204);

    expect(await entries()).toEqual([{ nodeId: treasure, userId: bob.id, level: "read" }]);
  });

  it("treats removing someone not on the list as done", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);

    expect((await disallow(treasure, "read", "bob", alice.cookie)).statusCode).toBe(204);
  });

  it("refuses a username nobody has", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);

    const response = await disallow(treasure, "read", "nobody-here", alice.cookie);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: "USER_NOT_FOUND" });
  });

  it("goes away with the node's access mode", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);
    await allow(treasure, "read", "bob", alice.cookie);

    await app.inject({ method: "DELETE", url: `/api/nodes/${treasure}/access`, headers: { cookie: alice.cookie } });

    expect(await entries()).toEqual([]);
  });
});

describe("access from the lists", () => {
  it("gives the higher level while the user is on both lists, and the other one after a removal", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);

    expect(await getNodeAccess(app.db, treasure, bob.id)).toMatchObject({ level: "none" });

    await allow(treasure, "read", "bob", alice.cookie);
    await allow(treasure, "write", "bob", alice.cookie);

    expect(await getNodeAccess(app.db, treasure, bob.id)).toMatchObject({ level: "write" });

    await disallow(treasure, "write", "bob", alice.cookie);

    expect(await getNodeAccess(app.db, treasure, bob.id)).toMatchObject({ level: "read" });
  });

  it("keeps a read-only entry through a switch to public read-only, and uses it again once private", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const carl = await signUp("Carl");
    const treasure = await privateTreasure(alice.cookie);
    await allow(treasure, "write", "bob", alice.cookie);
    await allow(treasure, "read", "carl", alice.cookie);

    await setMode(treasure, "public_read", alice.cookie);

    expect(await entries()).toHaveLength(2);
    expect(await getNodeAccess(app.db, treasure, bob.id)).toMatchObject({ level: "write" });
    expect(await getNodeAccess(app.db, treasure, carl.id)).toMatchObject({ level: "read" });

    await setMode(treasure, "private", alice.cookie);

    expect(await getNodeAccess(app.db, treasure, carl.id)).toMatchObject({ level: "read" });
  });

  it("can still remove an entry the current mode doesn't use", async () => {
    const alice = await signUp("Alice");
    await signUp("Carl");
    const treasure = await privateTreasure(alice.cookie);
    await allow(treasure, "read", "carl", alice.cookie);
    await setMode(treasure, "public_write", alice.cookie);

    expect((await disallow(treasure, "read", "carl", alice.cookie)).statusCode).toBe(204);
    expect(await entries()).toEqual([]);
  });
});

describe("who may change allowlists", () => {
  it("asks anonymous visitors to sign in", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);

    expect((await allow(treasure, "read", "alice")).statusCode).toBe(401);
    expect((await disallow(treasure, "read", "alice")).statusCode).toBe(401);
  });

  it("refuses a non-owner who can see the node, and hides it from one who can't", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);

    expect((await allow(treasure, "write", "bob", bob.cookie)).statusCode).toBe(404);
    expect((await disallow(treasure, "write", "bob", bob.cookie)).statusCode).toBe(404);

    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access`,
      payload: { mode: "public_read" },
      headers: { cookie: alice.cookie },
    });

    expect((await allow(treasure, "write", "bob", bob.cookie)).statusCode).toBe(403);
    expect((await disallow(treasure, "write", "bob", bob.cookie)).statusCode).toBe(403);
    expect(await entries()).toEqual([]);
  });

  it("lets a read-only collaborator see the node but not change its lists", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    await signUp("Carol");
    const treasure = await privateTreasure(alice.cookie);
    await allow(treasure, "read", "bob", alice.cookie);

    expect((await allow(treasure, "write", "carol", bob.cookie)).statusCode).toBe(403);
    expect((await allow(treasure, "write", "bob", bob.cookie)).statusCode).toBe(403);
    expect(await entries()).toEqual([{ nodeId: treasure, userId: bob.id, level: "read" }]);
  });

  it("answers Not Found for anonymous notes and missing nodes", async () => {
    const alice = await signUp("Alice");
    const opened = await app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path: "x/y" } });
    const anonymousNote = opened.json<{ id: string }>().id;
    const missing = "00000000-0000-4000-8000-000000000000";

    for (const nodeId of [anonymousNote, missing]) {
      const response = await allow(nodeId, "read", "alice", alice.cookie);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: "NODE_NOT_FOUND" });
      expect((await disallow(nodeId, "read", "alice", alice.cookie)).statusCode).toBe(404);
    }
  });
});
