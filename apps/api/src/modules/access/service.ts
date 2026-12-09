import { sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeAccessSettings, nodes } from "../../db/schema.js";
import { resolveAccess } from "./resolve.js";
import type { AccessChain, AccessMode, AccessResult } from "./types.js";

/** Null for a missing node or an anonymous one: anonymous notes never go through the resolver. */
export async function loadAccessChain(db: DrizzleDatabase, nodeId: string): Promise<AccessChain | null> {
  const result = await db.execute<{ id: string; owner_id: string | null; mode: AccessMode | null }>(sql`
    WITH RECURSIVE chain(id, parent_id, owner_id, depth) AS (
      SELECT id, parent_id, owner_id, 0
      FROM ${nodes}
      WHERE id = ${nodeId}
      UNION ALL
      SELECT n.id, n.parent_id, n.owner_id, c.depth + 1
      FROM ${nodes} n
      INNER JOIN chain c ON n.id = c.parent_id
    ) CYCLE id SET is_cycle USING path
    SELECT c.id, c.owner_id, s.mode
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
        ? { mode: row.mode, readWriteUsers: [], readOnlyUsers: [], secretLevels: [], blacklist: null }
        : null,
    })),
  };
}

export async function getNodeAccess(
  db: DrizzleDatabase,
  nodeId: string,
  userId: string | null,
): Promise<AccessResult | null> {
  const chain = await loadAccessChain(db, nodeId);
  return chain && resolveAccess({ userId, grants: [] }, chain);
}
