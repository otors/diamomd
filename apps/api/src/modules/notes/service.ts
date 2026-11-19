import type { ParsedName } from "@diamomd/shared/names";
import type { NoteResponse, OpenNoteResponse } from "@diamomd/shared/notes";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeContent, nodes } from "../../db/schema.js";
import { findOrCreateSegment, type Transaction } from "../nodes/segments.js";

type Executor = DrizzleDatabase | Transaction;

const isAnonymousNote = (id: string) => and(eq(nodes.id, id), isNull(nodes.ownerId), eq(nodes.extension, "md"));

/**
 * Concurrency: a competing `INSERT … ON CONFLICT DO NOTHING` waits for the other transaction to
 * commit, and the following SELECT (a new statement under READ COMMITTED) then sees its row.
 * Every caller walks the path top-down in the same order, so two opens cannot deadlock.
 */
export async function openAnonymousNote(
  db: DrizzleDatabase,
  segments: readonly ParsedName[],
): Promise<OpenNoteResponse> {
  if (segments.length === 0) throw new Error("openAnonymousNote needs at least one segment");

  return db.transaction(async (tx) => {
    let parentId: string | null = null;
    let created = false;
    const displayPath: string[] = [];

    for (const segment of segments) {
      const node = await findOrCreateSegment(tx, segment, parentId);
      parentId = node.id;
      created = node.created;
      displayPath.push(node.displayName);
    }

    const id = parentId!;
    const text = (await readNoteText(tx, id))?.text ?? "";
    return { id, displayPath, text, created };
  });
}

async function readNoteText(db: Executor, id: string): Promise<NoteResponse | undefined> {
  const [row] = await db
    .select({ id: nodes.id, text: sql<string>`coalesce(${nodeContent.plainText}, '')` })
    .from(nodes)
    .leftJoin(nodeContent, eq(nodeContent.nodeId, nodes.id))
    .where(isAnonymousNote(id));
  return row;
}

export async function getNoteText(db: DrizzleDatabase, id: string): Promise<NoteResponse | undefined> {
  return readNoteText(db, id);
}

/** TEMPORARY(R3): replaced by Yjs persistence. Last write wins. Returns false if the note does not exist. */
export async function saveNoteText(db: DrizzleDatabase, id: string, text: string): Promise<boolean> {
  const [note] = await db.select({ id: nodes.id }).from(nodes).where(isAnonymousNote(id));
  if (!note) return false;

  await db
    .insert(nodeContent)
    .values({ nodeId: id, plainText: text })
    .onConflictDoUpdate({ target: nodeContent.nodeId, set: { plainText: text } });
  return true;
}
