import { normalizeUsername } from "@diamomd/shared/auth";
import type { Treasure } from "@diamomd/shared/users";
import { eq, sql } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodeAccessSettings, nodeAllowlistEntries, nodeSecrets, nodes, users } from "../../db/schema.js";
import { resolveAccess } from "../access/resolve.js";
import type { AccessMode, SecretGrant, StoredSecret } from "../access/types.js";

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
