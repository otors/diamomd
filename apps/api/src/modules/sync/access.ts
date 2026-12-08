import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";
import { getNodeAccess } from "../access/service.js";
import { isNote } from "../notes/service.js";

/** The single place that decides who may open a node's live connection. */
export async function canOpenSyncDocument(db: DrizzleDatabase, nodeId: string, viewerId: string | null) {
  const [note] = await db.select({ ownerId: nodes.ownerId }).from(nodes).where(isNote(nodeId));
  if (!note) return false;
  if (note.ownerId === null) return true;

  // Write, not read: until R8 makes the sync server enforce read-only, any open connection can edit.
  const access = await getNodeAccess(db, nodeId, viewerId);
  return access?.level === "write";
}
