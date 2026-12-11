import { NOTE_TEXT_TYPE, type OpenNoteResponse } from "@diamomd/shared/notes";
import type { SyncPersistence } from "@diamomd/sync";
import { eq, sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { buildApp } from "../../app.js";
import { nodeContent, nodes } from "../../db/schema.js";
import { TEST_DATABASE_URL } from "../../test/database-url.js";
import { createNotePersistence } from "./persistence.js";

let app: Awaited<ReturnType<typeof buildApp>>;
let persistence: SyncPersistence;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
  persistence = createNotePersistence(app.db);
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE nodes CASCADE`);
});

async function createNote(sprint1Text?: string) {
  const response = await app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path: "note" } });
  const { id } = response.json<OpenNoteResponse>();
  if (sprint1Text !== undefined) await app.db.insert(nodeContent).values({ nodeId: id, plainText: sprint1Text });
  return id;
}

function docWith(text: string) {
  const doc = new Y.Doc();
  doc.getText(NOTE_TEXT_TYPE).insert(0, text);
  return doc;
}

async function load(id: string) {
  const doc = new Y.Doc();
  await persistence.load(id, doc);
  return doc;
}

const textOf = (doc: Y.Doc) => doc.getText(NOTE_TEXT_TYPE).toString();

async function contentRow(id: string) {
  const [row] = await app.db.select().from(nodeContent).where(eq(nodeContent.nodeId, id));
  return row;
}

describe("note persistence", () => {
  it("stores a document and loads it back", async () => {
    const id = await createNote();
    const changedAt = new Date("2026-11-21T10:00:00Z");

    await persistence.store(id, docWith("hello"), changedAt);

    expect(textOf(await load(id))).toBe("hello");
    expect(await contentRow(id)).toMatchObject({ plainText: "hello", isEmpty: false, lastActivityAt: changedAt });
  });

  it("overwrites the stored state on the next save", async () => {
    const id = await createNote();
    const doc = docWith("first");
    await persistence.store(id, doc, new Date());

    doc.getText(NOTE_TEXT_TYPE).insert(5, " and second");
    await persistence.store(id, doc, new Date());

    expect(textOf(await load(id))).toBe("first and second");
  });

  it.each([
    ["no text", "", true],
    ["only whitespace", " \n\t ", true],
    ["text", "  x  ", false],
  ])("records a note with %s as empty: %s", async (_, text, isEmpty) => {
    const id = await createNote();

    await persistence.store(id, docWith(text), new Date());

    expect((await contentRow(id))?.isEmpty).toBe(isEmpty);
  });

  it("loads an empty document for a note that was never saved", async () => {
    const id = await createNote();

    expect(textOf(await load(id))).toBe("");
    expect(await contentRow(id)).toBeUndefined();
  });

  it("seeds a Sprint 1 note's plain text once and reuses that seed on later loads", async () => {
    const id = await createNote("from sprint 1");

    const first = await load(id);
    const later = await load(id);
    Y.applyUpdate(later, Y.encodeStateAsUpdate(first));

    expect(textOf(first)).toBe("from sprint 1");
    expect(textOf(later)).toBe("from sprint 1");
  });

  it("uses the other seed when another server seeds the note first", async () => {
    const id = await createNote("from sprint 1");
    const winner = docWith("from sprint 1");
    const other = new pg.Client({ connectionString: TEST_DATABASE_URL });
    await other.connect();

    try {
      await other.query("BEGIN");
      await other.query("UPDATE node_content SET yjs_state = $1 WHERE node_id = $2", [
        Buffer.from(Y.encodeStateAsUpdate(winner)),
        id,
      ]);
      const loading = load(id);
      // Not on `other`: inside its open transaction pg_stat_activity is a snapshot that never updates.
      await vi.waitFor(async () => {
        const result = await app.db.$client.query(
          `SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE 'update "node_content"%'`,
        );
        expect(result.rows).toHaveLength(1);
      });
      await other.query("COMMIT");

      const loaded = await loading;
      Y.applyUpdate(winner, Y.encodeStateAsUpdate(loaded));
      expect(textOf(winner)).toBe("from sprint 1");
    } finally {
      await other.end();
    }
  });

  it("does not seed a Sprint 1 note that has no text", async () => {
    const id = await createNote("");

    expect(textOf(await load(id))).toBe("");
    expect((await contentRow(id))?.yjsState).toBeNull();
  });

  it("skips saving a note that was deleted while it was open", async () => {
    const id = await createNote();
    await app.db.delete(nodes).where(eq(nodes.id, id));

    await expect(persistence.store(id, docWith("orphan"), new Date())).resolves.toBeUndefined();
    expect(await contentRow(id)).toBeUndefined();
  });
});
