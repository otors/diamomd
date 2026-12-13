import { MAX_SEGMENTS } from "@diamomd/shared/names";
import { sql } from "drizzle-orm";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";
import { loadVisibleNodeAccess } from "../access/service.js";
import type { SecretGrant } from "../access/types.js";

type AccessSubtreeRow = {
  parent_id: string | null;
  subtree_ids: string[] | null;
};

async function loadParentAndSubtreeIds(
  db: DrizzleDatabase,
  nodeId: string,
): Promise<{ parentId: string | null; subtreeIds: string[] }> {
  const result = await db.execute<AccessSubtreeRow>(sql`
    WITH RECURSIVE subtree(id, depth) AS (
      SELECT id, 0
      FROM ${nodes}
      WHERE id = ${nodeId}::uuid
      UNION ALL
      SELECT n.id, s.depth + 1
      FROM ${nodes} n
      INNER JOIN subtree s ON n.parent_id = s.id
      WHERE s.depth < ${MAX_SEGMENTS}
    )
    SELECT
      (SELECT parent_id FROM ${nodes} WHERE id = ${nodeId}::uuid) AS parent_id,
      COALESCE(array_agg(id), ARRAY[]::uuid[]) AS subtree_ids
    FROM subtree
  `);

  const row = result.rows[0];
  return {
    parentId: row?.parent_id ?? null,
    subtreeIds: row?.subtree_ids ?? [nodeId],
  };
}

/**
 * Notifies live explorer subscribers that a parent node's direct children changed.
 * Never throws: failures are logged without sensitive data so committed mutations still succeed.
 */
export function notifyChildrenChangedSafe(
  fastify: Pick<FastifyInstance, "explorerLive">,
  parentId: string | null | undefined,
  log: FastifyBaseLogger,
): void {
  if (!parentId) return;
  try {
    fastify.explorerLive.notifyChildrenChanged(parentId);
  } catch (err) {
    log.warn({ err, nodeId: parentId }, "Failed to emit live explorer children_changed notification");
  }
}

/**
 * Handles live explorer updates after a P9 access rule change on `nodeId`:
 * 1. Reauthorizes all active subscriptions across `nodeId` and its descendants (up to `MAX_SEGMENTS`).
 * 2. Notifies `parentId` (if any) and every node in the subtree so remaining subscribers refresh.
 *
 * Never throws: errors are logged without sensitive data so committed access changes still respond normally.
 */
export async function notifyAccessChangedSafe(
  fastify: Pick<FastifyInstance, "db" | "explorerLive">,
  nodeId: string,
  log: FastifyBaseLogger,
): Promise<void> {
  try {
    const { parentId, subtreeIds } = await loadParentAndSubtreeIds(fastify.db, nodeId);
    const authorize = async (id: string, viewerId: string | null, grants: SecretGrant[]) =>
      (await loadVisibleNodeAccess(fastify.db, id, viewerId, grants)) !== null;

    await fastify.explorerLive.reauthorizeSubtree(subtreeIds, authorize, { notifyRemoved: true });

    const toNotify = new Set<string>(subtreeIds);
    if (parentId) toNotify.add(parentId);
    for (const id of toNotify) {
      fastify.explorerLive.notifyChildrenChanged(id);
    }
  } catch (err) {
    log.warn({ err, nodeId }, "Failed to propagate live explorer access change");
  }
}
