import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeAccessSettings, nodeAllowlistEntries, nodeSecrets, nodes, users } from "../../db/schema.js";
import type { AccessMode } from "./types.js";
import { getNodeAccess, loadAccessChain } from "./service.js";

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

async function createUser(username: string) {
  const [user] = await app.db
    .insert(users)
    .values({ name: username, email: `${username}@example.com`, username })
    .returning({ id: users.id });
  return user!.id;
}

async function createNode(name: string, ownerId: string | null, parentId: string | null = null) {
  const [node] = await app.db
    .insert(nodes)
    .values({ name, displayName: name, ownerId, parentId, isFolder: true })
    .returning({ id: nodes.id });
  return node!.id;
}

const setMode = (nodeId: string, mode: AccessMode) => app.db.insert(nodeAccessSettings).values({ nodeId, mode });

describe("loadAccessChain", () => {
  it("returns the node and its ancestors in order, with the settings each one has", async () => {
    const alice = await createUser("alice");
    const treasure = await createNode("t", alice);
    const folder = await createNode("f", alice, treasure);
    const note = await createNode("n", alice, folder);
    await setMode(folder, "private");

    expect(await loadAccessChain(app.db, note)).toEqual({
      ownerId: alice,
      nodes: [
        { nodeId: note, settings: null },
        {
          nodeId: folder,
          settings: { mode: "private", readWriteUsers: [], readOnlyUsers: [], secrets: [], blacklist: null },
        },
        { nodeId: treasure, settings: null },
      ],
    });
  });

  it("lists each stored secret's level and id, without its hash", async () => {
    const alice = await createUser("alice");
    const treasure = await createNode("t", alice);
    await setMode(treasure, "private");
    const [write] = await app.db
      .insert(nodeSecrets)
      .values({ nodeId: treasure, level: "write", hash: "write-hash" })
      .returning({ secretId: nodeSecrets.secretId });
    const [read] = await app.db
      .insert(nodeSecrets)
      .values({ nodeId: treasure, level: "read", hash: "read-hash" })
      .returning({ secretId: nodeSecrets.secretId });

    const chain = await loadAccessChain(app.db, treasure);

    expect(chain?.nodes[0]?.settings?.secrets).toEqual([
      { level: "read", secretId: read!.secretId },
      { level: "write", secretId: write!.secretId },
    ]);
  });

  it("lists each node's read-write and read-only users", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const carol = await createUser("carol");
    const treasure = await createNode("t", alice);
    const folder = await createNode("f", alice, treasure);
    await setMode(treasure, "private");
    await setMode(folder, "private");
    await app.db.insert(nodeAllowlistEntries).values([
      { nodeId: treasure, userId: bob, level: "write" },
      { nodeId: treasure, userId: bob, level: "read" },
      { nodeId: treasure, userId: carol, level: "read" },
      { nodeId: folder, userId: carol, level: "write" },
    ]);

    const chain = await loadAccessChain(app.db, folder);

    expect(chain?.nodes[0]?.settings).toMatchObject({ readWriteUsers: [carol], readOnlyUsers: [] });
    expect(chain?.nodes[1]?.settings?.readWriteUsers).toEqual([bob]);
    expect(chain?.nodes[1]?.settings?.readOnlyUsers).toEqual([bob, carol].sort());
  });

  it("returns null for a missing or anonymous node", async () => {
    const anonymous = await createNode("a", null);

    expect(await loadAccessChain(app.db, anonymous)).toBeNull();
    expect(await loadAccessChain(app.db, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("stops when the parents loop back on themselves", async () => {
    const alice = await createUser("alice");
    const x = await createNode("x", alice);
    const y = await createNode("y", alice, x);
    await app.db.update(nodes).set({ parentId: y }).where(eq(nodes.id, x));

    const chain = await loadAccessChain(app.db, x);

    expect(chain?.nodes.map((node) => node.nodeId)).toEqual([x, y]);
  });
});

describe("node_access_settings", () => {
  it("accepts settings on an owned node and refuses them on an anonymous one", async () => {
    const alice = await createUser("alice");
    const owned = await createNode("t", alice);
    const anonymousVault = await createNode("v", null);
    const anonymousNote = await createNode("n", null, anonymousVault);

    await expect(setMode(owned, "private")).resolves.toBeDefined();
    await expect(setMode(anonymousVault, "private")).rejects.toThrow();
    await expect(setMode(anonymousNote, "public_write")).rejects.toThrow();
  });

  it("refuses moving existing settings onto an anonymous node", async () => {
    const alice = await createUser("alice");
    const owned = await createNode("t", alice);
    const anonymous = await createNode("v", null);
    await setMode(owned, "private");

    await expect(
      app.db.update(nodeAccessSettings).set({ nodeId: anonymous }).where(eq(nodeAccessSettings.nodeId, owned)),
    ).rejects.toThrow();
  });
});

describe("node_secrets", () => {
  it("needs the node's own settings and goes away with them", async () => {
    const alice = await createUser("alice");
    const treasure = await createNode("t", alice);
    const addSecret = () => app.db.insert(nodeSecrets).values({ nodeId: treasure, level: "read", hash: "h" });

    await expect(addSecret()).rejects.toThrow();

    await setMode(treasure, "private");
    await addSecret();
    await app.db.delete(nodeAccessSettings).where(eq(nodeAccessSettings.nodeId, treasure));

    expect(await app.db.select().from(nodeSecrets)).toEqual([]);
  });
});

describe("node_allowlist_entries", () => {
  it("needs the node's own settings and goes away with them or with the user", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const carol = await createUser("carol");
    const treasure = await createNode("t", alice);
    const allow = (userId: string) =>
      app.db.insert(nodeAllowlistEntries).values({ nodeId: treasure, userId, level: "read" });

    await expect(allow(bob)).rejects.toThrow();

    await setMode(treasure, "private");
    await allow(bob);
    await allow(carol);
    await app.db.delete(users).where(eq(users.id, carol));

    expect(await app.db.select({ userId: nodeAllowlistEntries.userId }).from(nodeAllowlistEntries)).toEqual([
      { userId: bob },
    ]);

    await app.db.delete(nodeAccessSettings).where(eq(nodeAccessSettings.nodeId, treasure));

    expect(await app.db.select().from(nodeAllowlistEntries)).toEqual([]);
  });
});

describe("getNodeAccess", () => {
  it("resolves against the stored settings", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const treasure = await createNode("t", alice);
    const note = await createNode("n", alice, treasure);

    expect(await getNodeAccess(app.db, note, bob)).toMatchObject({ level: "read", governingNodeId: null });

    await setMode(treasure, "private");

    expect(await getNodeAccess(app.db, note, bob)).toMatchObject({ level: "none", governingNodeId: treasure });
    expect(await getNodeAccess(app.db, note, alice)).toMatchObject({ level: "write", isOwner: true });
  });

  it("uses only the governing node's allowlists", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const treasure = await createNode("t", alice);
    const folder = await createNode("f", alice, treasure);
    await setMode(treasure, "private");
    await app.db.insert(nodeAllowlistEntries).values({ nodeId: treasure, userId: bob, level: "write" });

    expect(await getNodeAccess(app.db, folder, bob)).toMatchObject({ level: "write" });

    await setMode(folder, "private");

    expect(await getNodeAccess(app.db, folder, bob)).toMatchObject({ level: "none", governingNodeId: folder });
  });
});
