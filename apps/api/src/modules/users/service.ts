import { normalizeUsername } from "@diamomd/shared/auth";
import type { Treasure } from "@diamomd/shared/users";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodes, users } from "../../db/schema.js";

export async function findUserByUsername(db: DrizzleDatabase, username: string) {
  const [user] = await db
    .select({ id: users.id, username: users.username, displayUsername: users.displayUsername })
    .from(users)
    .where(eq(users.username, normalizeUsername(username)));
  if (!user?.username) return null;
  return { id: user.id, username: user.username, displayUsername: user.displayUsername ?? user.username };
}

export async function listTreasures(db: DrizzleDatabase, ownerId: string): Promise<Treasure[]> {
  const rows = await db
    .select({
      id: nodes.id,
      name: nodes.name,
      displayName: nodes.displayName,
      createdAt: nodes.createdAt,
      updatedAt: nodes.updatedAt,
    })
    .from(nodes)
    .where(and(isNull(nodes.parentId), eq(nodes.ownerId, ownerId), eq(nodes.isFolder, true)))
    .orderBy(desc(nodes.createdAt), nodes.name);

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}
