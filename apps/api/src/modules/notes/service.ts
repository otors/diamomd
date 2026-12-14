import type { ParsedName } from "@diamomd/shared/names";
import type { NoteResponse, OpenNoteResponse } from "@diamomd/shared/notes";
import { and, eq, sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeContent, nodes } from "../../db/schema.js";
import { resolveAccess } from "../access/resolve.js";
import { loadNoteAccessState } from "../access/service.js";
import type { SecretGrant } from "../access/types.js";
import { openSegmentPath, type Transaction } from "../nodes/segments.js";

type Executor = DrizzleDatabase | Transaction;

export const isNote = (id: string) => and(eq(nodes.id, id), eq(nodes.extension, "md"));

/**
 * Concurrency: a competing `INSERT … ON CONFLICT DO NOTHING` waits for the other transaction to
 * commit, and the following SELECT (a new statement under READ COMMITTED) then sees its row.
 * Every caller walks the path top-down in the same order, so two opens cannot deadlock.
 */
export async function openAnonymousNote(
  db: DrizzleDatabase,
  segments: readonly ParsedName[],
): Promise<{ note: OpenNoteResponse; createdParentIds: string[] }> {
  if (segments.length === 0) throw new Error("openAnonymousNote needs at least one segment");

  return db.transaction(async (tx) => {
    const { id, displayPath, created, createdParentIds } = await openSegmentPath(tx, segments, null);
    const text = (await readNoteText(tx, id))?.text ?? "";
    return { note: { id, displayPath, text, created }, createdParentIds };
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
  grants: SecretGrant[] = [],
): Promise<NoteResponse | undefined> {
  const state = await loadNoteAccessState(db, id);
  if (state.kind === "missing") return undefined;
  if (state.kind === "owned") {
    const access = resolveAccess({ userId: viewerId, grants }, state.chain);
    if (access.level === "none") return undefined;
  }
  return readNoteText(db, id);
}
