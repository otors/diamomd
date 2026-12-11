import type { AccessMode, VaultNode } from "@diamomd/shared/vaults";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeAccessSettings } from "../../db/schema.js";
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

async function created(parentId: string | null, name: string, cookie: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/nodes",
    payload: { parentId, name, isFolder: true },
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return response.json<VaultNode>().id;
}

const setMode = (nodeId: string, mode: AccessMode, cookie?: string) =>
  app.inject({
    method: "PUT",
    url: `/api/nodes/${nodeId}/access`,
    payload: { mode },
    headers: cookie ? { cookie } : {},
  });

const clearMode = (nodeId: string, cookie?: string) =>
  app.inject({ method: "DELETE", url: `/api/nodes/${nodeId}/access`, headers: cookie ? { cookie } : {} });

const levelFor = async (nodeId: string, userId: string | null) => (await getNodeAccess(app.db, nodeId, userId))?.level;

describe("PUT /nodes/:nodeId/access", () => {
  it.each([
    ["public_read", "read"],
    ["public_write", "write"],
    ["private", "none"],
  ] as const)("stores %s, giving strangers and anonymous visitors %s", async (mode, level) => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await created(null, "Work", alice.cookie);

    const response = await setMode(treasure, mode, alice.cookie);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ nodeId: treasure, mode });
    expect(await levelFor(treasure, bob.id)).toBe(level);
    expect(await levelFor(treasure, null)).toBe(level);
    expect(await levelFor(treasure, alice.id)).toBe("write");
  });

  it("replaces the node's mode instead of adding a second one", async () => {
    const alice = await signUp("Alice");
    const treasure = await created(null, "Work", alice.cookie);

    await setMode(treasure, "private", alice.cookie);
    await setMode(treasure, "public_write", alice.cookie);

    const rows = await app.db.select().from(nodeAccessSettings).where(eq(nodeAccessSettings.nodeId, treasure));
    expect(rows.map((row) => row.mode)).toEqual(["public_write"]);
  });

  it("hides a private note from GET /notes/:id for everyone but the owner", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await created(null, "Work", alice.cookie);
    const note = await created(treasure, "Plan", alice.cookie);
    const read = (cookie?: string) =>
      app.inject({ method: "GET", url: `/api/notes/${note}`, headers: cookie ? { cookie } : {} });

    expect((await read()).statusCode).toBe(200);

    await setMode(treasure, "private", alice.cookie);

    expect((await read()).statusCode).toBe(404);
    expect((await read(bob.cookie)).statusCode).toBe(404);
    expect((await read(alice.cookie)).statusCode).toBe(200);
  });
});

describe("inheritance", () => {
  it("follows the nearest node with settings through several levels, and falls back when cleared", async () => {
    const alice = await signUp("Alice");
    const treasure = await created(null, "Work", alice.cookie);
    const folder = await created(treasure, "Projects", alice.cookie);
    const subfolder = await created(folder, "2026", alice.cookie);
    const note = await created(subfolder, "Plan", alice.cookie);

    expect(await levelFor(note, null)).toBe("read");

    await setMode(treasure, "private", alice.cookie);
    expect(await levelFor(note, null)).toBe("none");

    await setMode(folder, "public_write", alice.cookie);
    expect(await levelFor(note, null)).toBe("write");
    expect(await levelFor(subfolder, null)).toBe("write");
    expect(await levelFor(treasure, null)).toBe("none");

    expect((await clearMode(folder, alice.cookie)).statusCode).toBe(204);
    expect(await levelFor(note, null)).toBe("none");

    expect((await clearMode(treasure, alice.cookie)).statusCode).toBe(204);
    expect(await levelFor(note, null)).toBe("read");
  });

  it("treats clearing a node that already inherits as done", async () => {
    const alice = await signUp("Alice");
    const treasure = await created(null, "Work", alice.cookie);

    expect((await clearMode(treasure, alice.cookie)).statusCode).toBe(204);
  });
});

describe("who may change access", () => {
  it("asks anonymous visitors to sign in", async () => {
    const alice = await signUp("Alice");
    const treasure = await created(null, "Work", alice.cookie);

    expect((await setMode(treasure, "private")).statusCode).toBe(401);
    expect((await clearMode(treasure)).statusCode).toBe(401);
  });

  it("refuses a non-owner, and answers Not Found when they can't see the node", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await created(null, "Work", alice.cookie);

    expect((await setMode(treasure, "public_write", bob.cookie)).statusCode).toBe(403);
    expect((await clearMode(treasure, bob.cookie)).statusCode).toBe(403);

    await setMode(treasure, "private", alice.cookie);

    expect((await setMode(treasure, "public_write", bob.cookie)).statusCode).toBe(404);
    expect((await clearMode(treasure, bob.cookie)).statusCode).toBe(404);
    expect(await levelFor(treasure, null)).toBe("none");
  });

  it("answers Not Found for anonymous notes and unknown ids", async () => {
    const alice = await signUp("Alice");
    const opened = await app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path: "x/y" } });
    const anonymousNote = opened.json<{ id: string }>().id;
    const unknown = "00000000-0000-4000-8000-000000000000";

    for (const id of [anonymousNote, unknown]) {
      const response = await setMode(id, "private", alice.cookie);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: "NODE_NOT_FOUND" });
      expect((await clearMode(id, alice.cookie)).statusCode).toBe(404);
    }
    expect(await app.db.select().from(nodeAccessSettings)).toEqual([]);
  });
});
