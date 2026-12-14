import { MAX_SEGMENTS, validateName } from "@diamomd/shared/names";
import type { CreateNodeBody, RenameNodeResponse, VaultNode } from "@diamomd/shared/vaults";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";
import { filterVisibleNodes, loadVisibleNodeAccess } from "../access/service.js";
import type { SecretGrant } from "../access/types.js";

const UNIQUE_VIOLATION = "23505";

export type RenameNodeResult =
  | { status: "ok"; node: RenameNodeResponse; parentId: string | null }
  | { status: "not_found" }
  | { status: "conflict" };

function getPgErrorCode(error: unknown): string | undefined {
  const err = error as { code?: string; cause?: { code?: string } };
  return err.cause?.code ?? err.code;
}

export async function renameNode(db: DrizzleDatabase, nodeId: string, rawName: string): Promise<RenameNodeResult> {
  const parsed = validateName(rawName);
  if (!parsed.ok) throw new Error(`Invalid node name passed to renameNode: ${parsed.error.message}`);

  try {
    const [updated] = await db
      .update(nodes)
      .set({ name: parsed.name, displayName: parsed.displayName })
      .where(and(eq(nodes.id, nodeId), isNull(nodes.ownerId), isNotNull(nodes.parentId)))
      .returning({ id: nodes.id, name: nodes.name, displayName: nodes.displayName, parentId: nodes.parentId });

    if (!updated) return { status: "not_found" };
    return {
      status: "ok",
      node: { id: updated.id, name: updated.name, displayName: updated.displayName },
      parentId: updated.parentId,
    };
  } catch (error) {
    if (getPgErrorCode(error) === UNIQUE_VIOLATION) return { status: "conflict" };
    throw error;
  }
}

export type CreateOwnedNodeResult =
  | { status: "ok"; node: VaultNode }
  | { status: "parent_not_found" }
  | { status: "forbidden" }
  | { status: "too_deep" }
  | { status: "conflict" };

export async function createOwnedNode(
  db: DrizzleDatabase,
  viewerId: string | null,
  { parentId, name: rawName, isFolder }: CreateNodeBody,
  grants: SecretGrant[] = [],
): Promise<CreateOwnedNodeResult> {
  const parsed = validateName(rawName);
  if (!parsed.ok) throw new Error(`Invalid node name passed to createOwnedNode: ${parsed.error.message}`);

  let ownerId: string;
  if (parentId === null) {
    if (viewerId === null) return { status: "forbidden" };
    ownerId = viewerId;
  } else {
    const visible = await loadVisibleNodeAccess(db, parentId, viewerId, grants);
    if (!visible) return { status: "parent_not_found" };
    if (visible.access.level !== "write") return { status: "forbidden" };
    if (visible.chain.nodes.length >= MAX_SEGMENTS) return { status: "too_deep" };
    ownerId = visible.chain.ownerId;
  }

  try {
    const [node] = await db
      .insert(nodes)
      .values({
        name: parsed.name,
        displayName: parsed.displayName,
        parentId,
        ownerId,
        isFolder: parentId === null ? true : isFolder,
      })
      .returning({
        id: nodes.id,
        name: nodes.name,
        displayName: nodes.displayName,
        extension: nodes.extension,
        parentId: nodes.parentId,
        isFolder: nodes.isFolder,
      });
    return { status: "ok", node: node! };
  } catch (error) {
    if (getPgErrorCode(error) === UNIQUE_VIOLATION) return { status: "conflict" };
    throw error;
  }
}

export async function deleteNode(db: DrizzleDatabase, nodeId: string): Promise<string | null> {
  // Guard against multi-node cycles (`nodes_not_own_parent` only prevents self-loops).
  const result = await db.execute<{ id: string; parent_id: string | null }>(sql`
    WITH RECURSIVE subtree AS (
      SELECT id, 1 AS depth
      FROM ${nodes}
      WHERE id = ${nodeId} AND owner_id IS NULL AND parent_id IS NOT NULL
      UNION ALL
      SELECT n.id, s.depth + 1
      FROM ${nodes} n
      INNER JOIN subtree s ON n.parent_id = s.id
      WHERE n.owner_id IS NULL
        AND s.depth < ${MAX_SEGMENTS}
    )
    DELETE FROM ${nodes}
    WHERE id IN (SELECT id FROM subtree)
    RETURNING id, parent_id
  `);

  const root = result.rows.find((row) => row.id === nodeId);
  return root?.parent_id ?? null;
}

/**
 * Lists direct accessible children of an owned node.
 * Returns `null` when the parent is missing, anonymous, or has `level === "none"` for the requester.
 */
export async function listNodeChildren(
  db: DrizzleDatabase,
  nodeId: string,
  viewerId: string | null = null,
  grants: SecretGrant[] = [],
): Promise<VaultNode[] | null> {
  const visible = await loadVisibleNodeAccess(db, nodeId, viewerId, grants);
  if (!visible) return null;

  const directRows = await db
    .select({
      id: nodes.id,
      name: nodes.name,
      displayName: nodes.displayName,
      extension: nodes.extension,
      parentId: nodes.parentId,
      isFolder: nodes.isFolder,
    })
    .from(nodes)
    .where(and(eq(nodes.parentId, nodeId), eq(nodes.ownerId, visible.chain.ownerId)))
    .orderBy(asc(nodes.name));

  return filterVisibleNodes(db, {
    rootParentId: nodeId,
    ownerId: visible.chain.ownerId,
    parentChainNodes: visible.chain.nodes,
    viewerId,
    grants,
    rows: directRows,
  });
}
