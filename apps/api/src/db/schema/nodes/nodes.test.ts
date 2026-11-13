import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { users } from "../auth/users.js";
import { nodeContent } from "./content.js";
import type { NodeExtension } from "@diamomd/shared/names";
import { nodes } from "./nodes.js";

// Adjust to your drizzle `out` folder (relative to this file).
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../../../drizzle", import.meta.url));

// SQLSTATE codes
const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";
const CHECK_VIOLATION = "23514";

const client = new PGlite();
const db = drizzle({ client });

/** Runs a query and returns the Postgres SQLSTATE it failed with, or undefined if it succeeded. */
async function sqlState(query: PromiseLike<unknown>): Promise<string | undefined> {
  try {
    await query;
    return undefined;
  } catch (error) {
    const e = error as { code?: string; cause?: { code?: string } };
    return e.cause?.code ?? e.code ?? "unknown";
  }
}

async function createUser(username: string) {
  const [user] = await db
    .insert(users)
    .values({ name: username, email: `${username}@example.com`, username })
    .returning();
  return user!;
}

async function createNode(values: {
  name: string;
  displayName?: string;
  extension?: NodeExtension;
  parentId?: string | null;
  ownerId?: string | null;
  id?: string;
}) {
  const [node] = await db
    .insert(nodes)
    .values({ ...values, displayName: values.displayName ?? values.name })
    .returning();
  return node!;
}

/** Deletes a node and all its descendants in one statement (what the API does after confirmation). */
function deleteSubtree(rootId: string) {
  return db.execute(sql`
    WITH RECURSIVE subtree AS (
      SELECT id FROM nodes WHERE id = ${rootId}
      UNION ALL
      SELECT n.id FROM nodes n JOIN subtree s ON n.parent_id = s.id
    )
    DELETE FROM nodes WHERE id IN (SELECT id FROM subtree)
  `);
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
});

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE users CASCADE`); // cascades to nodes and node_content
});

afterAll(async () => {
  await client.close();
});

describe("migration", () => {
  it("creates nodes and node_content on an empty database", async () => {
    const result = await db.execute<{ table_name: string }>(sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('nodes', 'node_content')
    `);
    expect(result.rows.map((r) => r.table_name).sort()).toEqual(["node_content", "nodes"]);
  });
});

describe("slug uniqueness (name is unique per owner + parent)", () => {
  it("rejects a duplicate name under the same parent", async () => {
    const alice = await createUser("alice");
    const parent = await createNode({ name: "projects", ownerId: alice.id });
    await createNode({ name: "diamo", ownerId: alice.id, parentId: parent.id });

    const state = await sqlState(createNode({ name: "diamo", ownerId: alice.id, parentId: parent.id }));
    expect(state).toBe(UNIQUE_VIOLATION);
  });

  it("rejects a duplicate top-level name for an anonymous node (NULL owner and NULL parent)", async () => {
    await createNode({ name: "scratch" });

    const state = await sqlState(createNode({ name: "scratch" }));
    expect(state).toBe(UNIQUE_VIOLATION);
  });

  it("rejects a duplicate top-level name for the same owner (NULL parent)", async () => {
    const alice = await createUser("alice");
    await createNode({ name: "journal", ownerId: alice.id });

    const state = await sqlState(createNode({ name: "journal", ownerId: alice.id }));
    expect(state).toBe(UNIQUE_VIOLATION);
  });

  it("allows the same name for different owners, anonymous vs owned, and under different parents", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");

    await createNode({ name: "notes" }); // anonymous top-level
    await createNode({ name: "notes", ownerId: alice.id });
    await createNode({ name: "notes", ownerId: bob.id });

    const a = await createNode({ name: "a", ownerId: alice.id });
    const b = await createNode({ name: "b", ownerId: alice.id });
    await createNode({ name: "todo", ownerId: alice.id, parentId: a.id });
    await createNode({ name: "todo", ownerId: alice.id, parentId: b.id });

    const all = await db.select().from(nodes).where(eq(nodes.name, "notes"));
    expect(all).toHaveLength(3);
  });
});

describe("name rules enforced by the database", () => {
  it("rejects a node that is its own parent", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(await sqlState(createNode({ id, name: "loop", parentId: id }))).toBe(CHECK_VIOLATION);
  });

  it("rejects empty names", async () => {
    expect(await sqlState(createNode({ name: "" }))).toBe(CHECK_VIOLATION);
  });

  it("rejects a name that is not NFC-normalized, and accepts the NFC form", async () => {
    const decomposed = "café"; // "e" + combining acute
    const composed = "café"; // "é"
    expect(decomposed.normalize("NFC")).toBe(composed);

    expect(await sqlState(createNode({ name: decomposed }))).toBe(CHECK_VIOLATION);
    expect(await sqlState(createNode({ name: composed }))).toBeUndefined();
  });
});

describe("note, folder and file nodes", () => {
  it("defaults to the md extension, and a note can have text and children at once", async () => {
    const photo = await createNode({ name: "photo" });
    expect(photo.extension).toBe("md");

    await createNode({ name: "raw", parentId: photo.id }); // photo/ is also a folder
    await db.insert(nodeContent).values({ nodeId: photo.id, plainText: "# Photo notes" });

    const children = await db.select().from(nodes).where(eq(nodes.parentId, photo.id));
    const content = await db.select().from(nodeContent).where(eq(nodeContent.nodeId, photo.id));
    expect(children).toHaveLength(1);
    expect(content).toHaveLength(1);
  });

  it("keeps note photo, folder photo/ and file photo.png apart as different nodes", async () => {
    const note = await createNode({ name: "photo" });
    const image = await createNode({ name: "photo.png", displayName: "Photo.PNG", extension: "png" });
    const base = await createNode({ name: "photo.base", extension: "base" });
    await createNode({ name: "inside", parentId: note.id });

    expect(new Set([note.id, image.id, base.id]).size).toBe(3);
    expect(image.extension).toBe("png");
  });

  it("keeps the casing the user typed in displayName; name is only the uniqueness key", async () => {
    const node = await createNode({ name: "something.png", displayName: "Something.png", extension: "png" });
    expect(node.displayName).toBe("Something.png");
    expect(node.name).toBe("something.png");

    // Same canonical name, different typed casing: still a duplicate.
    const state = await sqlState(createNode({ name: "something.png", displayName: "SOMETHING.PNG", extension: "png" }));
    expect(state).toBe(UNIQUE_VIOLATION);
  });

  it("rejects a file node whose name does not end with its extension", async () => {
    expect(await sqlState(createNode({ name: "photo", extension: "png" }))).toBe(CHECK_VIOLATION);
    expect(await sqlState(createNode({ name: "photo.pdf", extension: "png" }))).toBe(CHECK_VIOLATION);
    expect(await sqlState(createNode({ name: "photo.png", extension: "png" }))).toBeUndefined();
  });

  it("does not let a note and a file share a name", async () => {
    await createNode({ name: "report.pdf", extension: "pdf" });
    // a typed note called "report.pdf" (extension md) would map to the same name
    const state = await sqlState(createNode({ name: "report.pdf" }));
    expect(state).toBe(UNIQUE_VIOLATION);
  });

  it("rejects an extension Obsidian does not support", async () => {
    const state = await sqlState(
      db.execute(sql`INSERT INTO nodes (name, display_name, extension) VALUES ('a.docx', 'a.docx', 'docx')`),
    );
    expect(state).toBe("22P02"); // invalid_text_representation (enum)
  });
});

describe("content", () => {
  it("allows at most one content row per node", async () => {
    const note = await createNode({ name: "note" });
    await db.insert(nodeContent).values({ nodeId: note.id, plainText: "first" });

    const state = await sqlState(db.insert(nodeContent).values({ nodeId: note.id, plainText: "second" }));
    expect(state).toBe(UNIQUE_VIOLATION);
  });

  it("allows a node with no content row at all", async () => {
    const folder = await createNode({ name: "folder" });
    expect(await db.select().from(nodeContent).where(eq(nodeContent.nodeId, folder.id))).toHaveLength(0);
  });
});

describe("deleting nodes", () => {
  it("is blocked while the node still has children", async () => {
    const parent = await createNode({ name: "parent" });
    await createNode({ name: "child", parentId: parent.id });

    const state = await sqlState(db.delete(nodes).where(eq(nodes.id, parent.id)));
    expect(state).toBe(FOREIGN_KEY_VIOLATION);
    expect(await db.select().from(nodes)).toHaveLength(2);
  });

  it("removes a whole subtree and its content in one explicit statement", async () => {
    const root = await createNode({ name: "root" });
    const child = await createNode({ name: "child", parentId: root.id });
    const leaf = await createNode({ name: "leaf", parentId: child.id });
    await db.insert(nodeContent).values({ nodeId: leaf.id, plainText: "bye" });
    const survivor = await createNode({ name: "survivor" });

    await deleteSubtree(root.id);

    const remaining = await db.select().from(nodes);
    expect(remaining.map((n) => n.id)).toEqual([survivor.id]);
    expect(await db.select().from(nodeContent)).toHaveLength(0);
  });

  it("deleting a user deletes every node they own (account deletion)", async () => {
    const alice = await createUser("alice");
    const top = await createNode({ name: "top", ownerId: alice.id });
    const mid = await createNode({ name: "mid", ownerId: alice.id, parentId: top.id });
    await createNode({ name: "leaf", ownerId: alice.id, parentId: mid.id });
    const anonymous = await createNode({ name: "anon" });

    await db.delete(users).where(eq(users.id, alice.id));

    const remaining = await db.select().from(nodes);
    expect(remaining.map((n) => n.id)).toEqual([anonymous.id]);
  });

  it("deleting only the content leaves the node and its children in place", async () => {
    const note = await createNode({ name: "note" });
    await createNode({ name: "sub", parentId: note.id });
    await db.insert(nodeContent).values({ nodeId: note.id, plainText: "text" });

    await db.delete(nodeContent).where(eq(nodeContent.nodeId, note.id));

    expect(await db.select().from(nodes)).toHaveLength(2);
    expect(await db.select().from(nodeContent)).toHaveLength(0);
  });
});
