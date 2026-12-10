import type { GoverningNode, NodeAccessRules, NodeAccessSettingsResponse } from "@diamomd/shared/vaults";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeAccessSettings, nodeAllowlistEntries, nodeSecrets, nodes, users } from "../../db/schema.js";
import type { PasswordHasher } from "../../util/password.js";
import { findUserByUsername } from "../users/service.js";
import { DEFAULT_SETTINGS, fitsMode, resolveAccess } from "./resolve.js";
import {
  isHidden,
  type AccessChain,
  type AllowlistLevel,
  type AccessMode,
  type AccessResult,
  type NodeAccessSettings,
  type SecretGrant,
  type SecretLevel,
  type StoredSecret,
} from "./types.js";

/** Null for a missing node or an anonymous one: anonymous notes never go through the resolver. */
export async function loadAccessChain(db: DrizzleDatabase, nodeId: string): Promise<AccessChain | null> {
  const result = await db.execute<{
    id: string;
    owner_id: string | null;
    mode: AccessMode | null;
    secrets: StoredSecret[];
    read_write_users: string[];
    read_only_users: string[];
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

  const ownerId = result.rows[0]?.owner_id;
  if (!ownerId) return null;

  return {
    ownerId,
    nodes: result.rows.map((row) => ({
      nodeId: row.id,
      settings: row.mode
        ? {
            mode: row.mode,
            readWriteUsers: row.read_write_users,
            readOnlyUsers: row.read_only_users,
            secrets: row.secrets,
            blacklist: null,
          }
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
  const chain = await loadAccessChain(db, nodeId);
  if (!chain) return { status: "not_found" };

  const access = resolveAccess({ userId: viewerId, grants: [] }, chain);
  if (isHidden(access)) return { status: "not_found" };
  if (!access.isOwner) return { status: "forbidden" };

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
