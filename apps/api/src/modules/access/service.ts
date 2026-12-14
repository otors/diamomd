import { MAX_SEGMENTS } from "@diamomd/shared/names";
import type {
  AccessTreeNode,
  GoverningNode,
  NodeAccessRules,
  NodeAccessSettingsResponse,
  NodeAccessTreeResponse,
} from "@diamomd/shared/vaults";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeAccessSettings, nodeAllowlistEntries, nodeSecrets, nodes, users } from "../../db/schema.js";
import type { PasswordHasher } from "../../util/password.js";
import { findUserByUsername } from "../users/service.js";
import { DEFAULT_SETTINGS, fitsMode, resolveAccess } from "./resolve.js";
import {
  type AccessChain,
  type AllowlistLevel,
  type AccessMode,
  type AccessResult,
  type NodeAccessSettings,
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

export function rowToNodeSettings(row: {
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

/** Loads any node's access chain in one query so missing, anonymous, and hidden nodes run the exact same SQL work. */
export async function loadNodeAccessState(db: DrizzleDatabase, nodeId: string): Promise<NoteAccessState> {
  const rows = await queryAccessChainRows(db, nodeId, false);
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
  grants: SecretGrant[] = [],
): Promise<VisibleNodeAccess | null> {
  const chain = await loadAccessChain(db, nodeId);
  if (!chain) return null;
  const access = resolveAccess({ userId: viewerId, grants }, chain);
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

export type VisibilityCandidate = {
  id: string;
  parentId: string | null;
};

/**
 * Filters `rows` (ordered shallowest-first) using `parentChainNodes` as the root
 * chain for `rootParentId`, loading node settings in one batch and omitting any
 * node whose resolved access is `"none"` along with all of its descendants.
 */
export async function filterVisibleNodes<T extends VisibilityCandidate>(
  db: DrizzleDatabase,
  {
    rootParentId,
    ownerId,
    parentChainNodes,
    viewerId,
    grants,
    rows,
  }: {
    rootParentId: string;
    ownerId: string;
    parentChainNodes: AccessChain["nodes"];
    viewerId: string | null;
    grants: SecretGrant[];
    rows: readonly T[];
  },
): Promise<T[]> {
  if (viewerId === ownerId || rows.length === 0) return [...rows];

  const settingsMap = await loadNodeSettingsByNodeIds(
    db,
    rows.map((row) => row.id),
  );
  const visibleIds = new Set<string>([rootParentId]);
  const chainNodesById = new Map<string, AccessChain["nodes"]>([[rootParentId, parentChainNodes]]);
  const filtered: T[] = [];

  for (const row of rows) {
    if (!row.parentId || !visibleIds.has(row.parentId)) continue;
    const parentChain = chainNodesById.get(row.parentId)!;
    const nodeChain: AccessChain["nodes"] = [
      { nodeId: row.id, settings: settingsMap.get(row.id) ?? null },
      ...parentChain,
    ];
    const access = resolveAccess({ userId: viewerId, grants }, { ownerId, nodes: nodeChain });
    if (access.level === "none") continue;
    visibleIds.add(row.id);
    chainNodesById.set(row.id, nodeChain);
    filtered.push(row);
  }

  return filtered;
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

const DEFAULT_ACCESS_RULES: NodeAccessRules = {
  mode: DEFAULT_SETTINGS.mode,
  allowlists: { read: [], write: [] },
  secrets: { read: false, write: false },
};

function mapUsernames(userIds: string[], usernamesById: Map<string, string>): string[] {
  return userIds
    .map((id) => usernamesById.get(id))
    .filter((name): name is string => name !== undefined)
    .sort((a, b) => a.localeCompare(b));
}

function toAccessRules(settings: NodeAccessSettings, usernamesById: Map<string, string>): NodeAccessRules {
  return {
    mode: settings.mode,
    allowlists: {
      read: mapUsernames(settings.readOnlyUsers, usernamesById),
      write: mapUsernames(settings.readWriteUsers, usernamesById),
    },
    secrets: {
      read: settings.secrets.some((secret) => secret.level === "read"),
      write: settings.secrets.some((secret) => secret.level === "write"),
    },
  };
}

export type GetNodeAccessSettingsResult =
  { status: "ok"; settings: NodeAccessSettingsResponse } | { status: "not_found" } | { status: "forbidden" };

export async function getNodeAccessSettings(
  db: DrizzleDatabase,
  viewerId: string,
  nodeId: string,
): Promise<GetNodeAccessSettingsResult> {
  const visible = await loadVisibleNodeAccess(db, nodeId, viewerId);
  if (!visible) return { status: "not_found" };
  if (!visible.access.isOwner) return { status: "forbidden" };
  const { chain, access } = visible;

  const ownSettings = chain.nodes[0]?.settings ?? null;
  const governingSettings =
    access.governingNodeId !== null
      ? (chain.nodes.find((node) => node.nodeId === access.governingNodeId)?.settings ?? null)
      : null;

  const userIds = Array.from(
    new Set([
      ...(ownSettings?.readOnlyUsers ?? []),
      ...(ownSettings?.readWriteUsers ?? []),
      ...(governingSettings?.readOnlyUsers ?? []),
      ...(governingSettings?.readWriteUsers ?? []),
    ]),
  );

  const usernamesById = new Map<string, string>();
  if (userIds.length > 0) {
    const rows = await db
      .select({ id: users.id, username: users.username, displayUsername: users.displayUsername })
      .from(users)
      .where(inArray(users.id, userIds));
    for (const row of rows) {
      const name = row.displayUsername ?? row.username;
      if (name) usernamesById.set(row.id, name);
    }
  }

  let governingNode: GoverningNode | null = null;
  if (access.governingNodeId !== null) {
    const [row] = await db
      .select({
        id: nodes.id,
        name: nodes.name,
        displayName: nodes.displayName,
        isFolder: nodes.isFolder,
      })
      .from(nodes)
      .where(eq(nodes.id, access.governingNodeId));
    governingNode = row ?? null;
  }

  const own = ownSettings ? toAccessRules(ownSettings, usernamesById) : null;
  const effective = governingSettings
    ? governingSettings === ownSettings && own
      ? own
      : toAccessRules(governingSettings, usernamesById)
    : DEFAULT_ACCESS_RULES;

  return {
    status: "ok",
    settings: { own, effective, governingNode },
  };
}

export type GetNodeAccessTreeResult =
  { status: "ok"; tree: NodeAccessTreeResponse } | { status: "not_found" } | { status: "forbidden" };

export async function getNodeAccessTree(
  db: DrizzleDatabase,
  viewerId: string,
  nodeId: string,
): Promise<GetNodeAccessTreeResult> {
  const visible = await loadVisibleNodeAccess(db, nodeId, viewerId);
  if (!visible) return { status: "not_found" };
  if (!visible.access.isOwner) return { status: "forbidden" };
  const { chain } = visible;

  const rootNodeId = chain.nodes[chain.nodes.length - 1]?.nodeId;
  if (!rootNodeId) return { status: "not_found" };

  const result = await db.execute<{
    id: string;
    name: string;
    display_name: string;
    parent_id: string | null;
    is_folder: boolean;
    own_mode: AccessMode | null;
  }>(sql`
    WITH RECURSIVE tree(id, name, display_name, parent_id, is_folder, depth) AS (
      SELECT id, name, display_name, parent_id, is_folder, 0
      FROM ${nodes}
      WHERE id = ${rootNodeId} AND owner_id = ${chain.ownerId}::uuid
      UNION ALL
      SELECT n.id, n.name, n.display_name, n.parent_id, n.is_folder, t.depth + 1
      FROM ${nodes} n
      INNER JOIN tree t ON n.parent_id = t.id
      WHERE n.owner_id = ${chain.ownerId}::uuid
        AND t.depth < ${MAX_SEGMENTS}
    ) CYCLE id SET is_cycle USING path
    SELECT t.id, t.name, t.display_name, t.parent_id, t.is_folder, s.mode AS own_mode
    FROM tree t
    LEFT JOIN ${nodeAccessSettings} s ON s.node_id = t.id
    WHERE NOT t.is_cycle
    ORDER BY t.depth ASC, t.name ASC
  `);

  const byId = new Map(result.rows.map((row) => [row.id, row]));

  const treeNodes: AccessTreeNode[] = result.rows.map((row) => {
    const nodeChain: AccessChain = { ownerId: chain.ownerId, nodes: [] };
    const visited = new Set<string>();
    let cursorId: string | null = row.id;
    while (cursorId && !visited.has(cursorId)) {
      visited.add(cursorId);
      const current = byId.get(cursorId);
      if (!current) break;
      nodeChain.nodes.push({
        nodeId: current.id,
        settings: current.own_mode
          ? { mode: current.own_mode, readWriteUsers: [], readOnlyUsers: [], secrets: [], blacklist: null }
          : null,
      });
      cursorId = current.parent_id;
    }

    const resolved = resolveAccess({ userId: viewerId, grants: [] }, nodeChain);
    const governingMode = resolved.governingNodeId ? byId.get(resolved.governingNodeId)?.own_mode : null;
    const effectiveMode = governingMode ?? DEFAULT_SETTINGS.mode;
    const source =
      resolved.governingNodeId === null ? "default" : resolved.governingNodeId === row.id ? "own" : "inherited";

    return {
      id: row.id,
      name: row.name,
      displayName: row.display_name,
      parentId: row.parent_id,
      isFolder: row.is_folder,
      effectiveMode,
      source,
    };
  });

  return {
    status: "ok",
    tree: { rootNodeId, nodes: treeNodes },
  };
}

export const DUMMY_NODE_ID = "00000000-0000-4000-8000-000000000000";

/** Valid argon2id hash with the same 64 MiB cost as `password.ts`, used to keep verify work constant. */
const DUMMY_SECRET_HASH =
  "$argon2id$v=19$m=65536,t=2,p=1$64rNx+w0TwdazdwEa9ZQTQ$XtSwmO6tiV2QBpD2aLfW2zLEaUo09UKonnpJLJtBQAc";

export type VerifyNodeSecretResult = { status: "ok"; grant: SecretGrant } | { status: "invalid" };

export async function verifySecretForResolved(
  db: DrizzleDatabase,
  hasher: PasswordHasher,
  {
    chain,
    resolved,
    secret,
    level,
  }: {
    chain: AccessChain | null;
    resolved: AccessResult | null;
    secret: string;
    level?: SecretLevel | undefined;
  },
): Promise<VerifyNodeSecretResult> {
  const governingNodeId = resolved?.governingNodeId ?? null;
  const governingSettings =
    governingNodeId !== null ? (chain?.nodes.find((node) => node.nodeId === governingNodeId)?.settings ?? null) : null;

  // Query node_secrets even when governingNodeId is null so missing and hidden nodes execute identical queries.
  const secretRows = await db
    .select({ level: nodeSecrets.level, hash: nodeSecrets.hash, secretId: nodeSecrets.secretId })
    .from(nodeSecrets)
    .where(eq(nodeSecrets.nodeId, governingNodeId ?? DUMMY_NODE_ID));

  // P11: when blacklist is loaded from DB, resolveAccess sets canRaiseWithSecret=false
  // (via mayUseSecrets) for anonymous or blocked users.
  // TODO(P11): if governingSettings has a blacklist and viewerId === null, prompt login.
  const secretsAllowed =
    resolved !== null &&
    governingNodeId !== null &&
    governingSettings !== null &&
    (resolved.isOwner || resolved.canRaiseWithSecret || resolved.level === "write");

  const rowByLevel = new Map(secretRows.map((row) => [row.level, row]));
  const levelsToCheck: readonly SecretLevel[] = level ? [level] : ["write", "read"];

  let matchedGrant: SecretGrant | null = null;
  for (const candidateLevel of levelsToCheck) {
    const row = rowByLevel.get(candidateLevel);
    const applicable =
      secretsAllowed &&
      governingSettings !== null &&
      fitsMode(governingSettings.mode, candidateLevel) &&
      row !== undefined;
    const matched = await hasher.verify(secret, applicable ? row.hash : DUMMY_SECRET_HASH);
    if (applicable && matched && matchedGrant === null) {
      matchedGrant = { nodeId: governingNodeId, level: candidateLevel, secretId: row.secretId };
    }
  }

  return matchedGrant ? { status: "ok", grant: matchedGrant } : { status: "invalid" };
}

/**
 * Verifies a secret against the governing node's applicable secrets.
 * Always runs the same number of DB queries (2) and argon2id verifications
 * (1 when `level` is specified, 2 when omitted) so missing, no-secret,
 * inapplicable-mode, and wrong-secret paths are indistinguishable.
 */
export async function verifyNodeSecret(
  db: DrizzleDatabase,
  hasher: PasswordHasher,
  {
    nodeId,
    viewerId,
    secret,
    level,
  }: { nodeId: string; viewerId: string | null; secret: string; level?: SecretLevel | undefined },
): Promise<VerifyNodeSecretResult> {
  const chain = await loadAccessChain(db, nodeId);
  const resolved = chain ? resolveAccess({ userId: viewerId, grants: [] }, chain) : null;
  return verifySecretForResolved(db, hasher, { chain, resolved, secret, level });
}
