import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";
import { isAnonymousNote } from "../notes/service.js";

/**
 * The single place that decides who may open a node's live connection. Only anonymous notes exist
 * for now; the Permission cards extend this.
 */
export async function canOpenSyncDocument(db: DrizzleDatabase, nodeId: string): Promise<boolean> {
  const [note] = await db.select({ id: nodes.id }).from(nodes).where(isAnonymousNote(nodeId));
  return note !== undefined;
}
