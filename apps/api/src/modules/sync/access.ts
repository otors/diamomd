import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";
import { getNodeAccess } from "../access/service.js";
import { isNote } from "../notes/service.js";

export type SyncDocumentAccess = "allowed" | "not_found" | "forbidden";

/** Distinguishes missing notes from denied permissions for live sync connections. */
export async function checkSyncDocumentAccess(
  db: DrizzleDatabase,
  nodeId: string,
  viewerId: string | null,
): Promise<SyncDocumentAccess> {
  const [note] = await db.select({ ownerId: nodes.ownerId }).from(nodes).where(isNote(nodeId));
  if (!note) return "not_found";
  if (note.ownerId === null) return "allowed";

  // Write, not read: until R8 makes the sync server enforce read-only, any open connection can edit.
  const access = await getNodeAccess(db, nodeId, viewerId);
  return access?.level === "write" ? "allowed" : "forbidden";
}

/** The single place that decides who may open a node's live connection. */
export async function canOpenSyncDocument(db: DrizzleDatabase, nodeId: string, viewerId: string | null) {
  return (await checkSyncDocumentAccess(db, nodeId, viewerId)) === "allowed";
}
