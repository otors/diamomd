import type { ParsedName } from "@diamomd/shared/names";
import { and, eq, isNull } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";

export type Transaction = Parameters<Parameters<DrizzleDatabase["transaction"]>[0]>[0];

export async function findOrCreateSegment(tx: Transaction, { name, displayName }: ParsedName, parentId: string | null) {
  const [inserted] = await tx
    .insert(nodes)
    .values({ name, displayName, parentId, ownerId: null })
    .onConflictDoNothing()
    .returning({ id: nodes.id, displayName: nodes.displayName });
  if (inserted) return { ...inserted, created: true };

  const [existing] = await tx
    .select({ id: nodes.id, displayName: nodes.displayName })
    .from(nodes)
    .where(
      and(
        isNull(nodes.ownerId),
        parentId === null ? isNull(nodes.parentId) : eq(nodes.parentId, parentId),
        eq(nodes.name, name),
      ),
    );
  if (!existing) throw new Error(`Node "${name}" conflicted on insert but could not be read back`);
  return { ...existing, created: false };
}
