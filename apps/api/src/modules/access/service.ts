import { eq, sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeAccessSettings, nodeSecrets, nodes } from "../../db/schema.js";
import { resolveAccess } from "./resolve.js";
import { isHidden, type AccessChain, type AccessMode, type AccessResult, type StoredSecret } from "./types.js";

/** Null for a missing node or an anonymous one: anonymous notes never go through the resolver. */
export async function loadAccessChain(db: DrizzleDatabase, nodeId: string): Promise<AccessChain | null> {
  const result = await db.execute<{
    id: string;
    owner_id: string | null;
    mode: AccessMode | null;
    secrets: StoredSecret[];
  }>(sql`
    WITH RECURSIVE chain(id, parent_id, owner_id, depth) AS (
      SELECT id, parent_id, owner_id, 0
      FROM ${nodes}
      WHERE id = ${nodeId}
      UNION ALL
      SELECT n.id, n.parent_id, n.owner_id, c.depth + 1
      FROM ${nodes} n
      INNER JOIN chain c ON n.id = c.parent_id
    ) CYCLE id SET is_cycle USING path
    SELECT c.id, c.owner_id, s.mode, COALESCE(
      (SELECT json_agg(json_build_object('level', ns.level, 'secretId', ns.secret_id) ORDER BY ns.level)
       FROM ${nodeSecrets} ns
       WHERE ns.node_id = c.id),
      '[]'::json
    ) AS secrets
    FROM chain c
    LEFT JOIN ${nodeAccessSettings} s ON s.node_id = c.id
    WHERE NOT c.is_cycle
    ORDER BY c.depth
  `);

  const ownerId = result.rows[0]?.owner_id;
  if (!ownerId) return null;

  return {
    ownerId,
    nodes: result.rows.map((row) => ({
      nodeId: row.id,
      settings: row.mode
        ? { mode: row.mode, readWriteUsers: [], readOnlyUsers: [], secrets: row.secrets, blacklist: null }
        : null,
    })),
  };
}

export type ChangeNodeAccessResult = { status: "ok" } | { status: "not_found" } | { status: "forbidden" };

async function checkOwner(db: DrizzleDatabase, viewerId: string, nodeId: string): Promise<ChangeNodeAccessResult> {
  const access = await getNodeAccess(db, nodeId, viewerId);
  if (!access || isHidden(access)) return { status: "not_found" };
  if (!access.isOwner) return { status: "forbidden" };
  return { status: "ok" };
}

export async function setNodeMode(
  db: DrizzleDatabase,
  viewerId: string,
  nodeId: string,
  mode: AccessMode,
): Promise<ChangeNodeAccessResult> {
  const check = await checkOwner(db, viewerId, nodeId);
  if (check.status !== "ok") return check;

  await db
    .insert(nodeAccessSettings)
    .values({ nodeId, mode })
    .onConflictDoUpdate({ target: nodeAccessSettings.nodeId, set: { mode, updatedAt: sql`now()` } });
  return check;
}

export async function clearNodeMode(
  db: DrizzleDatabase,
  viewerId: string,
  nodeId: string,
): Promise<ChangeNodeAccessResult> {
  const check = await checkOwner(db, viewerId, nodeId);
  if (check.status !== "ok") return check;

  await db.delete(nodeAccessSettings).where(eq(nodeAccessSettings.nodeId, nodeId));
  return check;
}

export async function getNodeAccess(
  db: DrizzleDatabase,
  nodeId: string,
  userId: string | null,
): Promise<AccessResult | null> {
  const chain = await loadAccessChain(db, nodeId);
  return chain && resolveAccess({ userId, grants: [] }, chain);
}
