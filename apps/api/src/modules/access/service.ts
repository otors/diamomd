import { and, eq, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeAccessSettings, nodeAllowlistEntries, nodeSecrets, nodes } from "../../db/schema.js";
import type { PasswordHasher } from "../../util/password.js";
import { findUserByUsername } from "../users/service.js";
import { fitsMode, resolveAccess } from "./resolve.js";
import {
  type AccessChain,
  type AllowlistLevel,
  type AccessMode,
  type AccessResult,
  type SecretGrant,
  type SecretLevel,
  type StoredSecret,
} from "./types.js";

type AccessChainRow = {
  id: string;
  owner_id: string | null;
  mode: AccessMode | null;
  secrets: StoredSecret[];
  read_write_users: string[];
  read_only_users: string[];
};

async function queryAccessChainRows(db: DrizzleDatabase, nodeId: string, noteOnly: boolean): Promise<AccessChainRow[]> {
  const anchorFilter = noteOnly ? sql`id = ${nodeId} AND extension = 'md'` : sql`id = ${nodeId}`;
  const result = await db.execute<AccessChainRow>(sql`
    WITH RECURSIVE chain(id, parent_id, owner_id, depth) AS (
      SELECT id, parent_id, owner_id, 0
      FROM ${nodes}
      WHERE ${anchorFilter}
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
    ) AS secrets,
    COALESCE(
      (SELECT json_agg(ae.user_id ORDER BY ae.user_id)
       FROM ${nodeAllowlistEntries} ae
       WHERE ae.node_id = c.id AND ae.level = 'write'),
      '[]'::json
    ) AS read_write_users,
    COALESCE(
      (SELECT json_agg(ae.user_id ORDER BY ae.user_id)
       FROM ${nodeAllowlistEntries} ae
       WHERE ae.node_id = c.id AND ae.level = 'read'),
      '[]'::json
    ) AS read_only_users
    FROM chain c
    LEFT JOIN ${nodeAccessSettings} s ON s.node_id = c.id
    WHERE NOT c.is_cycle
    ORDER BY c.depth
  `);
  return result.rows;
}

function rowToNodeSettings(row: {
  mode: AccessMode | null;
  secrets: StoredSecret[];
  read_write_users: string[];
  read_only_users: string[];
}): AccessChain["nodes"][number]["settings"] {
  return row.mode
    ? {
        mode: row.mode,
        readWriteUsers: row.read_write_users,
        readOnlyUsers: row.read_only_users,
        secrets: row.secrets,
        blacklist: null,
      }
    : null;
}

function toAccessChain(ownerId: string, rows: AccessChainRow[]): AccessChain {
  return {
    ownerId,
    nodes: rows.map((row) => ({
      nodeId: row.id,
      settings: rowToNodeSettings(row),
    })),
  };
}

/** Null for a missing node or an anonymous one: anonymous notes never go through the resolver. */
export async function loadAccessChain(db: DrizzleDatabase, nodeId: string): Promise<AccessChain | null> {
  const rows = await queryAccessChainRows(db, nodeId, false);
  const ownerId = rows[0]?.owner_id;
  if (!ownerId) return null;
  return toAccessChain(ownerId, rows);
}

export type NoteAccessState = { kind: "missing" } | { kind: "anonymous" } | { kind: "owned"; chain: AccessChain };

/** Loads a note's access chain in one query so missing and hidden notes run the exact same SQL work. */
export async function loadNoteAccessState(db: DrizzleDatabase, noteId: string): Promise<NoteAccessState> {
  const rows = await queryAccessChainRows(db, noteId, true);
  if (rows.length === 0) return { kind: "missing" };
  const ownerId = rows[0]?.owner_id;
  if (!ownerId) return { kind: "anonymous" };
  return { kind: "owned", chain: toAccessChain(ownerId, rows) };
}

export type ChangeNodeAccessResult = { status: "ok" } | { status: "not_found" } | { status: "forbidden" };

async function checkOwner(db: DrizzleDatabase, viewerId: string, nodeId: string): Promise<ChangeNodeAccessResult> {
  const visible = await loadVisibleNodeAccess(db, nodeId, viewerId);
  if (!visible) return { status: "not_found" };
  if (!visible.access.isOwner) return { status: "forbidden" };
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

export type NotForModeResult = { status: "not_for_mode"; mode: AccessMode };

export type SetNodeSecretResult =
  ChangeNodeAccessResult | { status: "no_settings" } | NotForModeResult | { status: "same_as_other" };

export async function setNodeSecret(
  db: DrizzleDatabase,
  hasher: PasswordHasher,
  viewerId: string,
  nodeId: string,
  level: SecretLevel,
  secret: string,
): Promise<SetNodeSecretResult> {
  const check = await checkOwner(db, viewerId, nodeId);
  if (check.status !== "ok") return check;

  const [settings] = await db
    .select({ mode: nodeAccessSettings.mode })
    .from(nodeAccessSettings)
    .where(eq(nodeAccessSettings.nodeId, nodeId));
  if (!settings) return { status: "no_settings" };
  if (!fitsMode(settings.mode, level)) return { status: "not_for_mode", mode: settings.mode };

  const [other] = await db
    .select({ hash: nodeSecrets.hash })
    .from(nodeSecrets)
    .where(and(eq(nodeSecrets.nodeId, nodeId), ne(nodeSecrets.level, level)));
  if (other && (await hasher.verify(secret, other.hash))) return { status: "same_as_other" };

  const hash = await hasher.hash(secret);
  const secretId = randomUUID();
  await db
    .insert(nodeSecrets)
    .values({ nodeId, level, hash, secretId })
    .onConflictDoUpdate({
      target: [nodeSecrets.nodeId, nodeSecrets.level],
      set: { hash, secretId, updatedAt: sql`now()` },
    });
  return check;
}

export async function removeNodeSecret(
  db: DrizzleDatabase,
  viewerId: string,
  nodeId: string,
  level: SecretLevel,
): Promise<ChangeNodeAccessResult> {
  const check = await checkOwner(db, viewerId, nodeId);
  if (check.status !== "ok") return check;

  await db.delete(nodeSecrets).where(and(eq(nodeSecrets.nodeId, nodeId), eq(nodeSecrets.level, level)));
  return check;
}

export type RemoveAllowlistUserResult = ChangeNodeAccessResult | { status: "user_not_found" };
export type AddAllowlistUserResult = RemoveAllowlistUserResult | { status: "no_settings" } | NotForModeResult;

export async function addAllowlistUser(
  db: DrizzleDatabase,
  viewerId: string,
  nodeId: string,
  level: AllowlistLevel,
  username: string,
): Promise<AddAllowlistUserResult> {
  const check = await checkOwner(db, viewerId, nodeId);
  if (check.status !== "ok") return check;

  const [settings] = await db
    .select({ mode: nodeAccessSettings.mode })
    .from(nodeAccessSettings)
    .where(eq(nodeAccessSettings.nodeId, nodeId));
  if (!settings) return { status: "no_settings" };
  if (!fitsMode(settings.mode, level)) return { status: "not_for_mode", mode: settings.mode };

  const user = await findUserByUsername(db, username);
  if (!user) return { status: "user_not_found" };

  await db.insert(nodeAllowlistEntries).values({ nodeId, userId: user.id, level }).onConflictDoNothing();
  return check;
}

export async function removeAllowlistUser(
  db: DrizzleDatabase,
  viewerId: string,
  nodeId: string,
  level: AllowlistLevel,
  username: string,
): Promise<RemoveAllowlistUserResult> {
  const check = await checkOwner(db, viewerId, nodeId);
  if (check.status !== "ok") return check;

  const user = await findUserByUsername(db, username);
  if (!user) return { status: "user_not_found" };

  await db
    .delete(nodeAllowlistEntries)
    .where(
      and(
        eq(nodeAllowlistEntries.nodeId, nodeId),
        eq(nodeAllowlistEntries.userId, user.id),
        eq(nodeAllowlistEntries.level, level),
      ),
    );
  return check;
}

export type VisibleNodeAccess = {
  chain: AccessChain;
  access: AccessResult;
};

/**
 * Loads a node's access chain and resolves it for `viewerId`, returning `null`
 * both when the node does not exist and when `access.level === "none"` (even
 * if `canRaiseWithSecret` is true) so ID-only routes treat hidden and missing
 * nodes identically.
 */
export async function loadVisibleNodeAccess(
  db: DrizzleDatabase,
  nodeId: string,
  viewerId: string | null,
): Promise<VisibleNodeAccess | null> {
  const chain = await loadAccessChain(db, nodeId);
  if (!chain) return null;
  const access = resolveAccess({ userId: viewerId, grants: [] }, chain);
  if (access.level === "none") return null;
  return { chain, access };
}

export type VaultRootAccessState =
  { kind: "missing" } | { kind: "anonymous" } | { kind: "owned"; ownerId: string; chainNodes: AccessChain["nodes"] };

/** Loads a vault root and its access settings in one query so missing and hidden vaults run the same SQL work. */
export async function loadVaultRootAccessState(db: DrizzleDatabase, vaultId: string): Promise<VaultRootAccessState> {
  const result = await db.execute<AccessChainRow>(sql`
    SELECT n.id, n.owner_id, s.mode, COALESCE(
      (SELECT json_agg(json_build_object('level', ns.level, 'secretId', ns.secret_id) ORDER BY ns.level)
       FROM ${nodeSecrets} ns
       WHERE ns.node_id = n.id),
      '[]'::json
    ) AS secrets,
    COALESCE(
      (SELECT json_agg(ae.user_id ORDER BY ae.user_id)
       FROM ${nodeAllowlistEntries} ae
       WHERE ae.node_id = n.id AND ae.level = 'write'),
      '[]'::json
    ) AS read_write_users,
    COALESCE(
      (SELECT json_agg(ae.user_id ORDER BY ae.user_id)
       FROM ${nodeAllowlistEntries} ae
       WHERE ae.node_id = n.id AND ae.level = 'read'),
      '[]'::json
    ) AS read_only_users
    FROM ${nodes} n
    LEFT JOIN ${nodeAccessSettings} s ON s.node_id = n.id
    WHERE n.id = ${vaultId} AND n.parent_id IS NULL AND n.is_folder = true
  `);

  const row = result.rows[0];
  if (!row) return { kind: "missing" };
  if (!row.owner_id) return { kind: "anonymous" };
  return {
    kind: "owned",
    ownerId: row.owner_id,
    chainNodes: [{ nodeId: row.id, settings: rowToNodeSettings(row) }],
  };
}

export async function loadNodeSettingsByNodeIds(
  db: DrizzleDatabase,
  nodeIds: readonly string[],
): Promise<Map<string, AccessChain["nodes"][number]["settings"]>> {
  const map = new Map<string, AccessChain["nodes"][number]["settings"]>();
  if (nodeIds.length === 0) return map;

  const idList = sql.join(
    nodeIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const result = await db.execute<Omit<AccessChainRow, "owner_id">>(sql`
    SELECT s.node_id AS id, s.mode,
    COALESCE(
      (SELECT json_agg(json_build_object('level', ns.level, 'secretId', ns.secret_id) ORDER BY ns.level)
       FROM ${nodeSecrets} ns
       WHERE ns.node_id = s.node_id),
      '[]'::json
    ) AS secrets,
    COALESCE(
      (SELECT json_agg(ae.user_id ORDER BY ae.user_id)
       FROM ${nodeAllowlistEntries} ae
       WHERE ae.node_id = s.node_id AND ae.level = 'write'),
      '[]'::json
    ) AS read_write_users,
    COALESCE(
      (SELECT json_agg(ae.user_id ORDER BY ae.user_id)
       FROM ${nodeAllowlistEntries} ae
       WHERE ae.node_id = s.node_id AND ae.level = 'read'),
      '[]'::json
    ) AS read_only_users
    FROM ${nodeAccessSettings} s
    WHERE s.node_id IN (${idList})
  `);

  for (const row of result.rows) {
    map.set(
      row.id,
      row.mode
        ? {
            mode: row.mode,
            readWriteUsers: row.read_write_users,
            readOnlyUsers: row.read_only_users,
            secrets: row.secrets,
            blacklist: null,
          }
        : null,
    );
  }
  return map;
}

export async function getNodeAccess(
  db: DrizzleDatabase,
  nodeId: string,
  userId: string | null,
  grants: SecretGrant[] = [],
): Promise<AccessResult | null> {
  const chain = await loadAccessChain(db, nodeId);
  return chain && resolveAccess({ userId, grants }, chain);
}
