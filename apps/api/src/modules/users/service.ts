import type { NodeExtension } from "@diamomd/shared/names";
import { normalizeUsername } from "@diamomd/shared/auth";
import type { Treasure } from "@diamomd/shared/users";
import type { ResolvePathResponse } from "@diamomd/shared/vaults";
import { eq, sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeAccessSettings, nodeAllowlistEntries, nodeSecrets, nodes, users } from "../../db/schema.js";
import { resolveAccess } from "../access/resolve.js";
import { DUMMY_NODE_ID, rowToNodeSettings } from "../access/service.js";
import type { AccessChain, AccessMode, AccessResult, SecretGrant, StoredSecret } from "../access/types.js";

type TreasureWithAccessRow = {
  id: string;
  name: string;
  display_name: string;
  created_at: string;
  updated_at: string;
  mode: AccessMode | null;
  secrets: StoredSecret[];
  read_write_users: string[];
  read_only_users: string[];
};

export async function findUserByUsername(db: DrizzleDatabase, username: string) {
  const [user] = await db
    .select({ id: users.id, username: users.username, displayUsername: users.displayUsername })
    .from(users)
    .where(eq(users.username, normalizeUsername(username)));
  if (!user?.username) return null;
  return { id: user.id, username: user.username, displayUsername: user.displayUsername ?? user.username };
}

export async function listTreasures(
  db: DrizzleDatabase,
  ownerId: string,
  viewerId: string | null = null,
  grants: SecretGrant[] = [],
): Promise<Treasure[]> {
  const result = await db.execute<TreasureWithAccessRow>(sql`
    SELECT n.id, n.name, n.display_name,
    to_char(n.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
    to_char(n.updated_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at,
    s.mode,
    COALESCE(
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
    WHERE n.parent_id IS NULL AND n.owner_id = ${ownerId}::uuid AND n.is_folder = true
    ORDER BY n.created_at DESC, n.name ASC
  `);

  const visibleRows =
    viewerId === ownerId
      ? result.rows
      : result.rows.filter((row) => {
          const settings = row.mode
            ? {
                mode: row.mode,
                readWriteUsers: row.read_write_users,
                readOnlyUsers: row.read_only_users,
                secrets: row.secrets,
                blacklist: null,
              }
            : null;
          const access = resolveAccess(
            { userId: viewerId, grants },
            { ownerId, nodes: [{ nodeId: row.id, settings }] },
          );
          return access.level !== "none";
        });

  return visibleRows.map((row) => ({
    id: row.id,
    name: row.name,
    displayName: row.display_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

type PathWalkRow = {
  depth: number;
  id: string;
  name: string;
  display_name: string;
  extension: NodeExtension;
  parent_id: string | null;
  is_folder: boolean;
  mode: AccessMode | null;
  secrets: StoredSecret[];
  read_write_users: string[];
  read_only_users: string[];
};

async function walkUserPath(
  db: DrizzleDatabase,
  ownerId: string | null,
  canonicalSegments: readonly string[],
): Promise<PathWalkRow[]> {
  const segmentValues = sql.join(
    canonicalSegments.map((seg, index) => sql`(${index}::int, ${seg}::text)`),
    sql`, `,
  );

  const result = await db.execute<PathWalkRow>(sql`
    WITH RECURSIVE target_segments(depth, seg_name) AS (
      VALUES ${segmentValues}
    ),
    walk(depth, id, name, display_name, extension, parent_id, is_folder) AS (
      SELECT 0, n.id, n.name, n.display_name, n.extension, n.parent_id, n.is_folder
      FROM ${nodes} n
      INNER JOIN target_segments ts ON ts.depth = 0 AND n.name = ts.seg_name
      WHERE n.owner_id = ${ownerId ?? DUMMY_NODE_ID}::uuid
        AND n.parent_id IS NULL
        AND n.is_folder = true
      UNION ALL
      SELECT w.depth + 1, n.id, n.name, n.display_name, n.extension, n.parent_id, n.is_folder
      FROM ${nodes} n
      INNER JOIN walk w ON n.parent_id = w.id
      INNER JOIN target_segments ts ON ts.depth = w.depth + 1 AND n.name = ts.seg_name
      WHERE n.owner_id = ${ownerId ?? DUMMY_NODE_ID}::uuid
    )
    SELECT w.depth, w.id, w.name, w.display_name, w.extension, w.parent_id, w.is_folder,
      s.mode,
      COALESCE(
        (SELECT json_agg(json_build_object('level', ns.level, 'secretId', ns.secret_id) ORDER BY ns.level)
         FROM ${nodeSecrets} ns
         WHERE ns.node_id = w.id),
        '[]'::json
      ) AS secrets,
      COALESCE(
        (SELECT json_agg(ae.user_id ORDER BY ae.user_id)
         FROM ${nodeAllowlistEntries} ae
         WHERE ae.node_id = w.id AND ae.level = 'write'),
        '[]'::json
      ) AS read_write_users,
      COALESCE(
        (SELECT json_agg(ae.user_id ORDER BY ae.user_id)
         FROM ${nodeAllowlistEntries} ae
         WHERE ae.node_id = w.id AND ae.level = 'read'),
        '[]'::json
      ) AS read_only_users
    FROM walk w
    LEFT JOIN ${nodeAccessSettings} s ON s.node_id = w.id
    ORDER BY w.depth ASC
  `);

  return result.rows;
}

export type ResolveUserPathResult = ResolvePathResponse | { status: "not_found" };

export async function resolveUserPath(
  db: DrizzleDatabase,
  {
    username,
    canonicalSegments,
    viewerId,
    grants,
  }: {
    username: string;
    canonicalSegments: readonly string[];
    viewerId: string | null;
    grants: SecretGrant[];
  },
): Promise<ResolveUserPathResult> {
  const user = await findUserByUsername(db, username);
  const rows = await walkUserPath(db, user?.id ?? null, canonicalSegments);
  if (!user || rows.length === 0) return { status: "not_found" };

  let chainNodes: AccessChain["nodes"] = [];
  let lastAccess: AccessResult | null = null;
  let firstHiddenOutcome: { status: "locked" } | { status: "not_found" } | null = null;
  for (const row of rows) {
    chainNodes = [{ nodeId: row.id, settings: rowToNodeSettings(row) }, ...chainNodes];
    lastAccess = resolveAccess({ userId: viewerId, grants }, { ownerId: user.id, nodes: chainNodes });
    if (lastAccess.level === "none" && !firstHiddenOutcome) {
      // P11: when blacklist is loaded from DB, resolveAccess sets canRaiseWithSecret=false
      // (via mayUseSecrets) for anonymous or blocked users, so they receive 404.
      firstHiddenOutcome = lastAccess.canRaiseWithSecret ? { status: "locked" } : { status: "not_found" };
    }
  }

  if (rows.length < canonicalSegments.length || !lastAccess || lastAccess.level === "none") {
    return firstHiddenOutcome ?? { status: "not_found" };
  }

  const target = rows[rows.length - 1]!;
  return {
    status: "ok",
    node: {
      id: target.id,
      name: target.name,
      displayName: target.display_name,
      extension: target.extension,
      parentId: target.parent_id,
      isFolder: target.is_folder,
    },
    access: {
      level: lastAccess.level,
      isOwner: lastAccess.isOwner,
      canRaiseWithSecret: lastAccess.canRaiseWithSecret,
    },
  };
}

export type PreparedPathUnlock = {
  limitKey: string;
  chain: AccessChain | null;
  resolved: AccessResult | null;
};

export async function preparePathUnlock(
  db: DrizzleDatabase,
  {
    username,
    canonicalSegments,
    viewerId,
    grants,
  }: {
    username: string;
    canonicalSegments: readonly string[];
    viewerId: string | null;
    grants: SecretGrant[];
  },
): Promise<PreparedPathUnlock> {
  const user = await findUserByUsername(db, username);
  const rows = await walkUserPath(db, user?.id ?? null, canonicalSegments);
  if (!user || rows.length === 0) {
    return {
      limitKey: `missing:${normalizeUsername(username)}:${canonicalSegments[0]!}`,
      chain: null,
      resolved: null,
    };
  }

  let chainNodes: AccessChain["nodes"] = [];
  let lastAccess: AccessResult | null = null;
  for (const row of rows) {
    chainNodes = [{ nodeId: row.id, settings: rowToNodeSettings(row) }, ...chainNodes];
    lastAccess = resolveAccess({ userId: viewerId, grants }, { ownerId: user.id, nodes: chainNodes });
    if (lastAccess.level === "none") {
      return {
        limitKey: lastAccess.governingNodeId ?? row.id,
        chain: { ownerId: user.id, nodes: chainNodes },
        resolved: lastAccess,
      };
    }
  }

  const lastRow = rows[rows.length - 1]!;
  if (rows.length < canonicalSegments.length || !lastAccess) {
    return {
      limitKey: lastAccess?.governingNodeId ?? lastRow.id,
      chain: null,
      resolved: null,
    };
  }

  return {
    limitKey: lastAccess.governingNodeId ?? lastRow.id,
    chain: { ownerId: user.id, nodes: chainNodes },
    resolved: lastAccess,
  };
}
