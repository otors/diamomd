import { and, isNull, or, eq } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";
import { isNote } from "../notes/service.js";

/**
 * The single place that decides who may open a node's live connection: anyone for an anonymous
 * note, only the owner for an owned one. The Permission cards extend this.
 */
export async function canOpenSyncDocument(db: DrizzleDatabase, nodeId: string, viewerId: string | null) {
  const ownedByViewer =
    viewerId === null ? isNull(nodes.ownerId) : or(isNull(nodes.ownerId), eq(nodes.ownerId, viewerId));
  const [note] = await db
    .select({ id: nodes.id })
    .from(nodes)
    .where(and(isNote(nodeId), ownedByViewer));
  return note !== undefined;
}
