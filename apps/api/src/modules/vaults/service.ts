import { MAX_SEGMENTS, type ParsedName } from "@diamomd/shared/names";
import type { OpenVaultResponse, VaultNode } from "@diamomd/shared/vaults";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";
import { findOrCreateSegment } from "../nodes/segments.js";

type VaultNodeRow = {
  id: string;
  name: string;
  display_name: string;
  extension: VaultNode["extension"];
  parent_id: string | null;
};

export async function openVault(db: DrizzleDatabase, segment: ParsedName): Promise<OpenVaultResponse> {
  return db.transaction((tx) => findOrCreateSegment(tx, segment, null));
}

export async function listVaultNodes(db: DrizzleDatabase, vaultId: string): Promise<VaultNode[] | null> {
  const [vault] = await db
    .select({ id: nodes.id })
    .from(nodes)
    .where(and(eq(nodes.id, vaultId), isNull(nodes.ownerId), isNull(nodes.parentId)));
  if (!vault) return null;

  // Guard against multi-node cycles (`nodes_not_own_parent` only prevents self-loops).
  const result = await db.execute<VaultNodeRow>(sql`
    WITH RECURSIVE descendants AS (
      SELECT id, name, display_name, extension, parent_id, 1 AS depth
      FROM ${nodes}
      WHERE parent_id = ${vaultId} AND owner_id IS NULL
      UNION ALL
      SELECT n.id, n.name, n.display_name, n.extension, n.parent_id, d.depth + 1
      FROM ${nodes} n
      INNER JOIN descendants d ON n.parent_id = d.id
      WHERE n.owner_id IS NULL
        AND d.depth < ${MAX_SEGMENTS}
    )
    SELECT id, name, display_name, extension, parent_id
    FROM descendants
    ORDER BY parent_id ASC NULLS FIRST, name ASC
  `);

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    displayName: row.display_name,
    extension: row.extension,
    parentId: row.parent_id,
  }));
}
