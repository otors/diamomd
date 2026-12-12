import type { AccessMode, VaultNode } from "@diamomd/shared/vaults";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeAccessSettings, nodeSecrets } from "../../db/schema.js";
import { signGrant } from "../access/grants.js";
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

const getAccess = (nodeId: string, cookie?: string) =>
  app.inject({ method: "GET", url: `/api/nodes/${nodeId}/access`, headers: cookie ? { cookie } : {} });

const getAccessTree = (nodeId: string, cookie?: string) =>
  app.inject({ method: "GET", url: `/api/nodes/${nodeId}/access/tree`, headers: cookie ? { cookie } : {} });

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

describe("GET /nodes/:nodeId/access", () => {
  it("returns default public_read with null own and governingNode when no node has settings", async () => {
    const alice = await signUp("Alice");
    const treasure = await created(null, "Work", alice.cookie);
    const note = await created(treasure, "Plan", alice.cookie);

    const response = await getAccess(note, alice.cookie);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      own: null,
      effective: {
        mode: "public_read",
        allowlists: { read: [], write: [] },
        secrets: { read: false, write: false },
      },
      governingNode: null,
    });
  });

  it("returns own, effective, and governingNode for the node's own settings without leaking secrets or hashes", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    await signUp("Carol");
    const treasure = await created(null, "Work", alice.cookie);

    await setMode(treasure, "private", alice.cookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/allowlists/read/Bob`,
      headers: { cookie: alice.cookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/allowlists/write/Carol`,
      headers: { cookie: alice.cookie },
    });
    const readSecret = "my-read-secret-123";
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/secrets/read`,
      payload: { secret: readSecret },
      headers: { cookie: alice.cookie },
    });

    const response = await getAccess(treasure, alice.cookie);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      own: {
        mode: "private",
        allowlists: { read: ["Bob"], write: ["Carol"] },
        secrets: { read: true, write: false },
      },
      effective: {
        mode: "private",
        allowlists: { read: ["Bob"], write: ["Carol"] },
        secrets: { read: true, write: false },
      },
      governingNode: {
        id: treasure,
        name: "work",
        displayName: "Work",
        isFolder: true,
      },
    });
    expect(response.body).not.toContain(readSecret);
    expect(response.body).not.toContain("hash");
    expect(response.body).not.toContain("secretId");
  });

  it("returns null own and inherited effective and governingNode when inheriting from an ancestor", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    const treasure = await created(null, "Work", alice.cookie);
    const folder = await created(treasure, "Projects", alice.cookie);
    const note = await created(folder, "Plan", alice.cookie);

    await setMode(treasure, "private", alice.cookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/allowlists/write/Bob`,
      headers: { cookie: alice.cookie },
    });
    const writeSecret = "my-write-secret-123";
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/secrets/write`,
      payload: { secret: writeSecret },
      headers: { cookie: alice.cookie },
    });

    const response = await getAccess(note, alice.cookie);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      own: null,
      effective: {
        mode: "private",
        allowlists: { read: [], write: ["Bob"] },
        secrets: { read: false, write: true },
      },
      governingNode: {
        id: treasure,
        name: "work",
        displayName: "Work",
        isFolder: true,
      },
    });
    expect(response.body).not.toContain(writeSecret);
    expect(response.body).not.toContain("hash");
  });

  it("refuses anonymous visitors, non-owners, and write-allowlisted users, and hides private nodes", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const carol = await signUp("Carol");
    const treasure = await created(null, "Work", alice.cookie);

    expect((await getAccess(treasure)).statusCode).toBe(401);
    expect((await getAccess(treasure, bob.cookie)).statusCode).toBe(403);

    await setMode(treasure, "public_write", alice.cookie);
    expect((await getAccess(treasure, bob.cookie)).statusCode).toBe(403);

    await setMode(treasure, "private", alice.cookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/allowlists/write/Bob`,
      headers: { cookie: alice.cookie },
    });

    expect((await getAccess(treasure, bob.cookie)).statusCode).toBe(403);
    expect((await getAccess(treasure, carol.cookie)).statusCode).toBe(404);
  });

  it("answers Not Found for anonymous notes and unknown ids", async () => {
    const alice = await signUp("Alice");
    const opened = await app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path: "x/y" } });
    const anonymousNote = opened.json<{ id: string }>().id;
    const unknown = "00000000-0000-4000-8000-000000000000";

    for (const id of [anonymousNote, unknown]) {
      const response = await getAccess(id, alice.cookie);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: "NODE_NOT_FOUND" });
    }
  });
});

describe("access endpoints security: non-owners never read or modify rules", () => {
  const attemptAllAccessEndpoints = async (nodeId: string, headers: Record<string, string>) => [
    await app.inject({ method: "GET", url: `/api/nodes/${nodeId}/access`, headers }),
    await app.inject({ method: "GET", url: `/api/nodes/${nodeId}/access/tree`, headers }),
    await app.inject({ method: "PUT", url: `/api/nodes/${nodeId}/access`, payload: { mode: "public_write" }, headers }),
    await app.inject({ method: "DELETE", url: `/api/nodes/${nodeId}/access`, headers }),
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${nodeId}/access/secrets/read`,
      payload: { secret: "intruder-secret" },
      headers,
    }),
    await app.inject({ method: "DELETE", url: `/api/nodes/${nodeId}/access/secrets/read`, headers }),
    await app.inject({ method: "PUT", url: `/api/nodes/${nodeId}/access/allowlists/read/Dave`, headers }),
    await app.inject({ method: "DELETE", url: `/api/nodes/${nodeId}/access/allowlists/read/Dave`, headers }),
  ];

  it("blocks anonymous visitors (401) and signed-in strangers (403) on public_write nodes across all access endpoints", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    await signUp("Dave");
    const treasure = await created(null, "Work", alice.cookie);
    await setMode(treasure, "public_write", alice.cookie);

    for (const res of await attemptAllAccessEndpoints(treasure, {})) {
      expect(res.statusCode).toBe(401);
    }

    for (const res of await attemptAllAccessEndpoints(treasure, { cookie: bob.cookie })) {
      expect(res.statusCode).toBe(403);
    }
  });

  it("blocks read-allowlisted and write-allowlisted users (403) across GET and all write access endpoints", async () => {
    const alice = await signUp("Alice");
    const reader = await signUp("Reader");
    const writer = await signUp("Writer");
    await signUp("Dave");
    const treasure = await created(null, "Work", alice.cookie);
    await setMode(treasure, "private", alice.cookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/allowlists/read/Reader`,
      headers: { cookie: alice.cookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/allowlists/write/Writer`,
      headers: { cookie: alice.cookie },
    });

    for (const userCookie of [reader.cookie, writer.cookie]) {
      for (const res of await attemptAllAccessEndpoints(treasure, { cookie: userCookie })) {
        expect(res.statusCode).toBe(403);
        expect(res.body).not.toContain("Reader");
        expect(res.body).not.toContain("Writer");
      }
    }
  });

  it("blocks users holding signed read or write secret grants across GET and all write access endpoints", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    await signUp("Dave");
    const treasure = await created(null, "Work", alice.cookie);
    await setMode(treasure, "private", alice.cookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/secrets/read`,
      payload: { secret: "read-secret-123" },
      headers: { cookie: alice.cookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/secrets/write`,
      payload: { secret: "write-secret-123" },
      headers: { cookie: alice.cookie },
    });

    const secrets = await app.db.select().from(nodeSecrets).where(eq(nodeSecrets.nodeId, treasure));
    for (const secretRow of secrets) {
      const grantToken = signGrant({ nodeId: treasure, level: secretRow.level, secretId: secretRow.secretId });
      const cookie = `${bob.cookie}; diamomd_grant=${grantToken}`;
      for (const res of await attemptAllAccessEndpoints(treasure, { cookie })) {
        expect([403, 404]).toContain(res.statusCode);
        expect(res.body).not.toContain("read-secret-123");
        expect(res.body).not.toContain("write-secret-123");
      }
    }
  });

  it("gives a write-grant holder on public_read the exact same 403 responses as any non-owner without a grant", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const carol = await signUp("Carol");
    await signUp("Dave");
    const treasure = await created(null, "Work", alice.cookie);
    await setMode(treasure, "public_read", alice.cookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access/secrets/write`,
      payload: { secret: "write-secret-123" },
      headers: { cookie: alice.cookie },
    });

    const [secretRow] = await app.db.select().from(nodeSecrets).where(eq(nodeSecrets.nodeId, treasure));
    const grantToken = signGrant({ nodeId: treasure, level: "write", secretId: secretRow!.secretId });

    const withoutGrant = await attemptAllAccessEndpoints(treasure, { cookie: carol.cookie });
    const withGrant = await attemptAllAccessEndpoints(treasure, {
      cookie: `${bob.cookie}; diamomd_grant=${grantToken}`,
    });

    expect(withGrant.map((r) => ({ status: r.statusCode, body: r.body }))).toEqual(
      withoutGrant.map((r) => ({ status: r.statusCode, body: r.body })),
    );
    for (const res of withGrant) {
      expect(res.statusCode).toBe(403);
    }
  });
});

describe("GET /nodes/:nodeId/access/tree", () => {
  it("returns the full Treasure tree with effectiveMode and source for any node, without allowlists, secrets, or hashes", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    const treasure = await created(null, "Work", alice.cookie);
    const folder = await created(treasure, "Research", alice.cookie);
    const subfolder = await created(folder, "2026", alice.cookie);
    const note = await created(subfolder, "Plan", alice.cookie);

    const defaultRes = await getAccessTree(note, alice.cookie);
    expect(defaultRes.statusCode).toBe(200);
    expect(defaultRes.json()).toEqual({
      rootNodeId: treasure,
      nodes: [
        {
          id: treasure,
          name: "work",
          displayName: "Work",
          parentId: null,
          isFolder: true,
          effectiveMode: "public_read",
          source: "default",
        },
        {
          id: folder,
          name: "research",
          displayName: "Research",
          parentId: treasure,
          isFolder: true,
          effectiveMode: "public_read",
          source: "default",
        },
        {
          id: subfolder,
          name: "2026",
          displayName: "2026",
          parentId: folder,
          isFolder: true,
          effectiveMode: "public_read",
          source: "default",
        },
        {
          id: note,
          name: "plan",
          displayName: "Plan",
          parentId: subfolder,
          isFolder: true,
          effectiveMode: "public_read",
          source: "default",
        },
      ],
    });

    await setMode(folder, "private", alice.cookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${folder}/access/allowlists/read/Bob`,
      headers: { cookie: alice.cookie },
    });
    const secret = "tree-secret-123";
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${folder}/access/secrets/write`,
      payload: { secret },
      headers: { cookie: alice.cookie },
    });
    await setMode(note, "public_write", alice.cookie);

    const updatedRes = await getAccessTree(subfolder, alice.cookie);
    expect(updatedRes.statusCode).toBe(200);
    expect(updatedRes.json()).toEqual({
      rootNodeId: treasure,
      nodes: [
        {
          id: treasure,
          name: "work",
          displayName: "Work",
          parentId: null,
          isFolder: true,
          effectiveMode: "public_read",
          source: "default",
        },
        {
          id: folder,
          name: "research",
          displayName: "Research",
          parentId: treasure,
          isFolder: true,
          effectiveMode: "private",
          source: "own",
        },
        {
          id: subfolder,
          name: "2026",
          displayName: "2026",
          parentId: folder,
          isFolder: true,
          effectiveMode: "private",
          source: "inherited",
        },
        {
          id: note,
          name: "plan",
          displayName: "Plan",
          parentId: subfolder,
          isFolder: true,
          effectiveMode: "public_write",
          source: "own",
        },
      ],
    });

    expect(updatedRes.body).not.toContain("Bob");
    expect(updatedRes.body).not.toContain(secret);
    expect(updatedRes.body).not.toContain("allowlists");
    expect(updatedRes.body).not.toContain("secrets");
    expect(updatedRes.body).not.toContain("hash");
    expect(updatedRes.body).not.toContain("secretId");
  });

  it("answers Not Found for anonymous notes and unknown ids, and hides private nodes from non-owners", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await created(null, "Work", alice.cookie);
    await setMode(treasure, "private", alice.cookie);
    expect((await getAccessTree(treasure, bob.cookie)).statusCode).toBe(404);

    const opened = await app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path: "x/y" } });
    const anonymousNote = opened.json<{ id: string }>().id;
    const unknown = "00000000-0000-4000-8000-000000000000";

    for (const id of [anonymousNote, unknown]) {
      const response = await getAccessTree(id, alice.cookie);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: "NODE_NOT_FOUND" });
    }
  });
});
