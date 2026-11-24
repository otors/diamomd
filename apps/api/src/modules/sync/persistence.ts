import { NOTE_TEXT_TYPE } from "@diamomd/shared/notes";
import type { SyncPersistence } from "@diamomd/sync";
import { and, eq, isNull } from "drizzle-orm";
import * as Y from "yjs";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeContent } from "../../db/schema.js";

const FOREIGN_KEY_VIOLATION = "23503";

export function createNotePersistence(db: DrizzleDatabase): SyncPersistence {
  return {
    async load(noteId, doc) {
      const state = await readOrSeedState(db, noteId);
      if (state) Y.applyUpdate(doc, state);
    },

    async store(noteId, doc, lastChangedAt) {
      const plainText = doc.getText(NOTE_TEXT_TYPE).toString();
      const content = {
        yjsState: Buffer.from(Y.encodeStateAsUpdate(doc)),
        plainText,
        isEmpty: plainText.trim() === "",
        lastActivityAt: lastChangedAt,
      };
      try {
        await db
          .insert(nodeContent)
          .values({ nodeId: noteId, ...content })
          .onConflictDoUpdate({ target: nodeContent.nodeId, set: content });
      } catch (error) {
        // The note was deleted while open: there is nothing left to save, and retrying would never succeed.
        if (sqlState(error) === FOREIGN_KEY_VIOLATION) return;
        throw error;
      }
    },
  };
}

/**
 * Sprint 1 notes only have plain text. Seeding it into a Yjs state must happen exactly once: a
 * second seed would be a second insert, and the text would appear twice. The conditional UPDATE
 * makes the first writer win; everyone else reads its state back.
 */
async function readOrSeedState(db: DrizzleDatabase, noteId: string): Promise<Uint8Array | undefined> {
  const [row] = await db
    .select({ yjsState: nodeContent.yjsState, plainText: nodeContent.plainText })
    .from(nodeContent)
    .where(eq(nodeContent.nodeId, noteId));
  if (!row) return undefined;
  if (row.yjsState) return row.yjsState;
  if (row.plainText === "") return undefined;

  const seed = Buffer.from(seedState(row.plainText));
  const [seeded] = await db
    .update(nodeContent)
    .set({ yjsState: seed })
    .where(and(eq(nodeContent.nodeId, noteId), isNull(nodeContent.yjsState)))
    .returning({ nodeId: nodeContent.nodeId });
  return seeded ? seed : readOrSeedState(db, noteId);
}

function seedState(text: string): Uint8Array {
  const doc = new Y.Doc();
  doc.getText(NOTE_TEXT_TYPE).insert(0, text);
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return state;
}

function sqlState(error: unknown): string | undefined {
  const e = error as { code?: string; cause?: { code?: string } };
  return e.cause?.code ?? e.code;
}
