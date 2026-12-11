import type { DrizzleDatabase } from "../../db/client.js";
import { resolveAccess } from "../access/resolve.js";
import { loadNoteAccessState } from "../access/service.js";
import type { SecretGrant } from "../access/types.js";

export type SyncDocumentAccess = "allowed" | "not_found" | "forbidden";

/** Distinguishes missing notes from denied permissions for live sync connections. */
export async function checkSyncDocumentAccess(
  db: DrizzleDatabase,
  nodeId: string,
  viewerId: string | null,
  grants: SecretGrant[] = [],
): Promise<SyncDocumentAccess> {
  const state = await loadNoteAccessState(db, nodeId);
  if (state.kind === "missing") return "not_found";
  if (state.kind === "anonymous") return "allowed";

  // Write, not read: until R8 makes the sync server enforce read-only, any open connection can edit.
  const access = resolveAccess({ userId: viewerId, grants }, state.chain);
  if (access.level === "none") return "not_found";
  return access.level === "write" ? "allowed" : "forbidden";
}

/** The single place that decides who may open a node's live connection. */
export async function canOpenSyncDocument(
  db: DrizzleDatabase,
  nodeId: string,
  viewerId: string | null,
  grants: SecretGrant[] = [],
) {
  return (await checkSyncDocumentAccess(db, nodeId, viewerId, grants)) === "allowed";
}
