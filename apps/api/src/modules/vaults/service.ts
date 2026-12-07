import { MAX_SEGMENTS, type ParsedName } from "@diamomd/shared/names";
import type { OpenNoteResponse } from "@diamomd/shared/notes";
import type { CreateVaultFolderResponse, OpenVaultResponse, VaultNode } from "@diamomd/shared/vaults";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";
import { findOrCreateSegment, openSegmentPath, type Transaction } from "../nodes/segments.js";
import { readNoteText } from "../notes/service.js";

type VaultExecutor = DrizzleDatabase | Transaction;

type VaultNodeRow = {
  id: string;
  name: string;
  display_name: string;
  extension: VaultNode["extension"];
  parent_id: string | null;
  is_folder: boolean;
};

async function findVault(db: VaultExecutor, vaultId: string) {
  const [vault] = await db
    .select({ id: nodes.id, ownerId: nodes.ownerId })
    .from(nodes)
    .where(and(eq(nodes.id, vaultId), isNull(nodes.parentId), eq(nodes.isFolder, true)));
  return vault ?? null;
}

async function findAnonymousVault(db: VaultExecutor, vaultId: string) {
  const vault = await findVault(db, vaultId);
  return vault?.ownerId === null ? vault : null;
}

export async function openVault(db: DrizzleDatabase, segment: ParsedName): Promise<OpenVaultResponse> {
  return db.transaction(async (tx) => {
    const { id, displayName, created } = await findOrCreateSegment(tx, segment, null, true);
    return { id, displayName, created };
  });
}

export async function listVaultNodes(db: DrizzleDatabase, vaultId: string): Promise<VaultNode[] | null> {
  const vault = await findVault(db, vaultId);
  if (!vault) return null;

  // Guard against multi-node cycles (`nodes_not_own_parent` only prevents self-loops).
  const result = await db.execute<VaultNodeRow>(sql`
    WITH RECURSIVE descendants AS (
      SELECT id, name, display_name, extension, parent_id, is_folder, 1 AS depth
      FROM ${nodes}
      WHERE parent_id = ${vaultId} AND owner_id IS NOT DISTINCT FROM ${vault.ownerId}::uuid
      UNION ALL
      SELECT n.id, n.name, n.display_name, n.extension, n.parent_id, n.is_folder, d.depth + 1
      FROM ${nodes} n
      INNER JOIN descendants d ON n.parent_id = d.id
      WHERE n.owner_id IS NOT DISTINCT FROM ${vault.ownerId}::uuid
        AND d.depth < ${MAX_SEGMENTS}
    )
    SELECT id, name, display_name, extension, parent_id, is_folder
    FROM descendants
    ORDER BY parent_id ASC NULLS FIRST, name ASC
  `);

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    displayName: row.display_name,
    extension: row.extension,
    parentId: row.parent_id,
    isFolder: row.is_folder,
  }));
}

export type OpenVaultNoteResult =
  { status: "ok"; note: OpenNoteResponse } | { status: "vault_not_found" } | { status: "conflict" };

export async function openVaultNote(
  db: DrizzleDatabase,
  vaultId: string,
  segments: readonly ParsedName[],
): Promise<OpenVaultNoteResult> {
  if (segments.length === 0) throw new Error("openVaultNote needs at least one segment");

  return db.transaction(async (tx) => {
    const vault = await findAnonymousVault(tx, vaultId);
    if (!vault) return { status: "vault_not_found" };

    const { id, displayPath, created, isFolder } = await openSegmentPath(tx, segments, vaultId, { asFolder: false });
    if (isFolder) return { status: "conflict" };

    const text = (await readNoteText(tx, id))?.text ?? "";
    return { status: "ok", note: { id, displayPath, text, created } };
  });
}

export type CreateVaultFolderResult =
  { status: "ok"; folder: CreateVaultFolderResponse } | { status: "vault_not_found" } | { status: "conflict" };

export async function createVaultFolder(
  db: DrizzleDatabase,
  vaultId: string,
  segments: readonly ParsedName[],
): Promise<CreateVaultFolderResult> {
  if (segments.length === 0) throw new Error("createVaultFolder needs at least one segment");

  return db.transaction(async (tx) => {
    const vault = await findAnonymousVault(tx, vaultId);
    if (!vault) return { status: "vault_not_found" };

    const { id, displayPath, created, isFolder } = await openSegmentPath(tx, segments, vaultId, { asFolder: true });
    if (!isFolder) return { status: "conflict" };

    return { status: "ok", folder: { id, displayPath, created } };
  });
}
