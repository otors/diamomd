import type { ParsedName } from "@diamomd/shared/names";
import type { NoteResponse, OpenNoteResponse } from "@diamomd/shared/notes";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeContent, nodes } from "../../db/schema.js";
import { getNodeAccess } from "../access/service.js";
import { openSegmentPath, type Transaction } from "../nodes/segments.js";

type Executor = DrizzleDatabase | Transaction;

export const isNote = (id: string) => and(eq(nodes.id, id), eq(nodes.extension, "md"));
export const isAnonymousNote = (id: string) => and(isNote(id), isNull(nodes.ownerId));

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
    const { id, displayPath, created } = await openSegmentPath(tx, segments, null);
    const text = (await readNoteText(tx, id))?.text ?? "";
    return { id, displayPath, text, created };
  });
}

export async function readNoteText(db: Executor, id: string): Promise<NoteResponse | undefined> {
  const [row] = await db
    .select({ id: nodes.id, text: sql<string>`coalesce(${nodeContent.plainText}, '')` })
    .from(nodes)
    .leftJoin(nodeContent, eq(nodeContent.nodeId, nodes.id))
    .where(isNote(id));
  return row;
}

export async function getNoteText(
  db: DrizzleDatabase,
  id: string,
  viewerId: string | null,
): Promise<NoteResponse | undefined> {
  const note = await readNoteText(db, id);
  if (!note) return undefined;
  const access = await getNodeAccess(db, id, viewerId);
  if (access?.level === "none") return undefined;
  return note;
}

/** TEMPORARY(R3): replaced by Yjs persistence. Last write wins. Returns false if the note does not exist. */
export async function saveNoteText(db: DrizzleDatabase, id: string, text: string): Promise<boolean> {
  const [note] = await db.select({ id: nodes.id }).from(nodes).where(isAnonymousNote(id));
  if (!note) return false;

  await db
    .insert(nodeContent)
    .values({ nodeId: id, plainText: text, isEmpty: text.trim() === "", yjsState: null })
    .onConflictDoUpdate({
      target: nodeContent.nodeId,
      set: { plainText: text, isEmpty: text.trim() === "", yjsState: null },
    });
  return true;
}
