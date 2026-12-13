import { MAX_SEGMENTS } from "@diamomd/shared/names";
import type { VaultNode } from "@diamomd/shared/vaults";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeAccessSettings, nodeContent, nodes } from "../../db/schema.js";
import type { AccessMode } from "../access/types.js";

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

const createNode = (body: { parentId: string | null; name: string; isFolder?: boolean }, cookie?: string) =>
  app.inject({
    method: "POST",
    url: "/api/nodes",
    payload: { isFolder: false, ...body },
    headers: cookie ? { cookie } : {},
  });

async function created(body: { parentId: string | null; name: string; isFolder?: boolean }, cookie: string) {
  const response = await createNode(body, cookie);
  expect(response.statusCode).toBe(200);
  return response.json<VaultNode>();
}

async function ownerOf(id: string) {
  const [row] = await app.db.select({ ownerId: nodes.ownerId }).from(nodes).where(eq(nodes.id, id));
  return row?.ownerId;
}

describe("POST /nodes", () => {
  it("creates a Treasure owned by the signed-in user, always as a folder", async () => {
    const alice = await signUp("Alice");

    const treasure = await created({ parentId: null, name: "Work", isFolder: false }, alice.cookie);

    expect(treasure).toMatchObject({ name: "work", displayName: "Work", parentId: null, isFolder: true });
    expect(await ownerOf(treasure.id)).toBe(alice.id);
  });

  it("allows a Treasure named like another user's Treasure", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");

    await created({ parentId: null, name: "Work" }, alice.cookie);
    const bobs = await created({ parentId: null, name: "Work" }, bob.cookie);

    expect(await ownerOf(bobs.id)).toBe(bob.id);
  });

  it("refuses the same name twice at one level for one owner, in any casing", async () => {
    const alice = await signUp("Alice");
    const treasure = await created({ parentId: null, name: "Work" }, alice.cookie);
    await created({ parentId: treasure.id, name: "Plan" }, alice.cookie);

    for (const body of [
      { parentId: null, name: "work" },
      { parentId: treasure.id, name: "PLAN", isFolder: true },
    ]) {
      const response = await createNode(body, alice.cookie);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: "NAME_CONFLICT" });
    }
  });

  it("creates a note inside a note that has text, and inside one that has subnotes", async () => {
    const alice = await signUp("Alice");
    const treasure = await created({ parentId: null, name: "Work" }, alice.cookie);
    const withText = await created({ parentId: treasure.id, name: "Plan" }, alice.cookie);
    await app.db.insert(nodeContent).values({ nodeId: withText.id, plainText: "Hello", isEmpty: false });
    const withSubnotes = await created({ parentId: treasure.id, name: "Ideas" }, alice.cookie);
    await created({ parentId: withSubnotes.id, name: "First" }, alice.cookie);

    const underText = await created({ parentId: withText.id, name: "Step 1" }, alice.cookie);
    const underSubnotes = await created({ parentId: withSubnotes.id, name: "Second" }, alice.cookie);

    expect(underText.parentId).toBe(withText.id);
    expect(underSubnotes.parentId).toBe(withSubnotes.id);
  });

  it("gives the new node the parent's owner and refuses other users", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await created({ parentId: null, name: "Work" }, alice.cookie);

    const note = await created({ parentId: treasure.id, name: "Plan" }, alice.cookie);
    const response = await createNode({ parentId: treasure.id, name: "Bob's" }, bob.cookie);

    expect(await ownerOf(note.id)).toBe(alice.id);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: "FORBIDDEN" });
  });

  it("requires a session", async () => {
    const response = await createNode({ parentId: null, name: "Work" });

    expect(response.statusCode).toBe(401);
    expect(await app.db.select().from(nodes)).toHaveLength(0);
  });

  it("returns 404 for an anonymous or missing parent", async () => {
    const alice = await signUp("Alice");
    const [anonymous] = await app.db
      .insert(nodes)
      .values({ name: "vault", displayName: "vault", isFolder: true })
      .returning({ id: nodes.id });

    for (const parentId of [anonymous!.id, crypto.randomUUID()]) {
      const response = await createNode({ parentId, name: "Plan" }, alice.cookie);
      expect(response.statusCode).toBe(404);
    }
  });

  it("refuses an invalid name", async () => {
    const alice = await signUp("Alice");

    const response = await createNode({ parentId: null, name: "a/b" }, alice.cookie);

    expect(response.statusCode).toBe(400);
  });

  it(`refuses to nest deeper than ${MAX_SEGMENTS} levels`, async () => {
    const alice = await signUp("Alice");
    let parentId: string | null = null;
    for (let level = 1; level <= MAX_SEGMENTS; level++) {
      parentId = (await created({ parentId, name: `Level ${level}` }, alice.cookie)).id;
    }

    const response = await createNode({ parentId, name: "Too deep" }, alice.cookie);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: "INVALID_PATH", code: "too_many_segments" });
  });
});

async function aliceWorkspace() {
  const alice = await signUp("Alice");
  const treasure = await created({ parentId: null, name: "Work" }, alice.cookie);
  const folder = await created({ parentId: treasure.id, name: "Ideas", isFolder: true }, alice.cookie);
  const note = await created({ parentId: folder.id, name: "Plan" }, alice.cookie);
  await app.db.insert(nodeContent).values({ nodeId: note.id, plainText: "Hello", isEmpty: false });
  return { alice, treasure, folder, note };
}

describe("owned vaults (Treasures)", () => {
  it("lists direct root children for visitors and the full Treasure tree for the owner", async () => {
    const { alice, treasure, folder, note } = await aliceWorkspace();
    const visitorResponse = await app.inject({ method: "GET", url: `/api/vaults/${treasure.id}/nodes` });
    expect(visitorResponse.statusCode).toBe(200);
    expect(visitorResponse.json<{ nodes: VaultNode[] }>().nodes.map((node) => node.id)).toEqual([folder.id]);

    const ownerResponse = await app.inject({
      method: "GET",
      url: `/api/vaults/${treasure.id}/nodes`,
      headers: { cookie: alice.cookie },
    });
    expect(ownerResponse.statusCode).toBe(200);
    expect(
      ownerResponse
        .json<{ nodes: VaultNode[] }>()
        .nodes.map((node) => node.id)
        .sort(),
    ).toEqual([folder.id, note.id].sort());
  });

  it("never creates by path inside a Treasure", async () => {
    const { treasure } = await aliceWorkspace();

    for (const url of [`/api/vaults/${treasure.id}/notes`, `/api/vaults/${treasure.id}/folders`]) {
      const response = await app.inject({ method: "POST", url, payload: { path: "New" } });
      expect(response.statusCode).toBe(404);
    }
  });

  it("lets anyone read an owned note's text", async () => {
    const { note } = await aliceWorkspace();
    const response = await app.inject({ method: "GET", url: `/api/notes/${note.id}` });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ id: note.id, text: "Hello" });
  });

  it("gives a sync ticket for a public_read note to readers and hides private notes", async () => {
    const { alice, treasure, note } = await aliceWorkspace();
    const bob = await signUp("Bob");
    const ticketFor = (cookie?: string) =>
      app.inject({ method: "POST", url: `/api/notes/${note.id}/sync-ticket`, headers: cookie ? { cookie } : {} });

    expect((await ticketFor(alice.cookie)).statusCode).toBe(200);
    expect((await ticketFor(bob.cookie)).statusCode).toBe(200);
    expect((await ticketFor()).statusCode).toBe(200);

    await app.db.insert(nodeAccessSettings).values({ nodeId: treasure.id, mode: "private" });
    expect((await ticketFor(alice.cookie)).statusCode).toBe(200);
    expect((await ticketFor(bob.cookie)).statusCode).toBe(404);
    expect((await ticketFor()).statusCode).toBe(404);
  });
});

describe("access settings on owned nodes", () => {
  const setMode = (nodeId: string, mode: AccessMode) => app.db.insert(nodeAccessSettings).values({ nodeId, mode });
  const read = (id: string, cookie?: string) =>
    app.inject({ method: "GET", url: `/api/notes/${id}`, headers: cookie ? { cookie } : {} });
  const ticket = (id: string, cookie?: string) =>
    app.inject({ method: "POST", url: `/api/notes/${id}/sync-ticket`, headers: cookie ? { cookie } : {} });

  it("hides everything under a private Treasure from everyone but the owner", async () => {
    const { alice, treasure, folder, note } = await aliceWorkspace();
    const bob = await signUp("Bob");
    await setMode(treasure.id, "private");

    expect((await read(note.id)).statusCode).toBe(404);
    expect((await read(note.id, bob.cookie)).statusCode).toBe(404);
    expect((await read(note.id, alice.cookie)).statusCode).toBe(200);
    expect((await createNode({ parentId: folder.id, name: "Bob's" }, bob.cookie)).statusCode).toBe(404);
  });

  it("lets a note with its own public settings be read inside a private folder", async () => {
    const { folder, note } = await aliceWorkspace();
    const bob = await signUp("Bob");
    await setMode(folder.id, "private");
    await setMode(note.id, "public_read");

    expect((await read(note.id)).statusCode).toBe(200);
    expect((await createNode({ parentId: folder.id, name: "Bob's" }, bob.cookie)).statusCode).toBe(404);
    expect((await createNode({ parentId: note.id, name: "Bob's" }, bob.cookie)).statusCode).toBe(403);
  });

  it("lets anyone write under a public read-write node, owned by the Treasure's owner", async () => {
    const { alice, folder, note } = await aliceWorkspace();
    await setMode(folder.id, "public_write");

    const response = await createNode({ parentId: folder.id, name: "Visitor" });

    expect(response.statusCode).toBe(200);
    expect(await ownerOf(response.json<VaultNode>().id)).toBe(alice.id);
    expect((await ticket(note.id)).statusCode).toBe(200);
  });

  it("refuses anonymous creation under a node that is only readable", async () => {
    const { folder } = await aliceWorkspace();

    expect((await createNode({ parentId: folder.id, name: "Visitor" })).statusCode).toBe(403);
  });

  it("lets a signed-in stranger write under a public read-write node", async () => {
    const { folder } = await aliceWorkspace();
    const bob = await signUp("Bob");
    await setMode(folder.id, "public_write");

    expect((await createNode({ parentId: folder.id, name: "Bob's" }, bob.cookie)).statusCode).toBe(200);
  });

  it("lets only the read-write list write under a public read-only node", async () => {
    const { alice, folder } = await aliceWorkspace();
    const bob = await signUp("Bob");
    const carl = await signUp("Carl");
    await setMode(folder.id, "public_read");
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${folder.id}/access/allowlists/write/bob`,
      headers: { cookie: alice.cookie },
    });

    expect((await createNode({ parentId: folder.id, name: "Bob's" }, bob.cookie)).statusCode).toBe(200);
    expect((await createNode({ parentId: folder.id, name: "Carl's" }, carl.cookie)).statusCode).toBe(403);
    expect((await createNode({ parentId: folder.id, name: "Visitor" })).statusCode).toBe(403);
  });
});
