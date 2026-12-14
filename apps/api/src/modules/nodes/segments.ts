import type { ParsedName } from "@diamomd/shared/names";
import { and, eq, isNull } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";

export type Transaction = Parameters<Parameters<DrizzleDatabase["transaction"]>[0]>[0];

export async function findOrCreateSegment(
  tx: Transaction,
  { name, displayName }: ParsedName,
  parentId: string | null,
  isFolder: boolean,
) {
  const [inserted] = await tx
    .insert(nodes)
    .values({ name, displayName, parentId, ownerId: null, isFolder })
    .onConflictDoNothing()
    .returning({ id: nodes.id, displayName: nodes.displayName, isFolder: nodes.isFolder });
  if (inserted) return { ...inserted, created: true };

  const [existing] = await tx
    .select({ id: nodes.id, displayName: nodes.displayName, isFolder: nodes.isFolder })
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

export async function openSegmentPath(
  tx: Transaction,
  segments: readonly ParsedName[],
  initialParentId: string | null,
  options?: { asFolder?: boolean },
) {
  const asFolder = options?.asFolder ?? false;
  let parentId = initialParentId;
  let created = false;
  let isTargetFolder = false;
  const displayPath: string[] = [];
  const createdParentIds: string[] = [];

  for (const [index, segment] of segments.entries()) {
    const isLast = index === segments.length - 1;
    const isFolder = isLast ? asFolder : true;
    const node = await findOrCreateSegment(tx, segment, parentId, isFolder);
    if (node.created && parentId !== null) createdParentIds.push(parentId);
    parentId = node.id;
    created = node.created;
    isTargetFolder = node.isFolder;
    displayPath.push(node.displayName);
  }

  return { id: parentId!, displayPath, created, isFolder: isTargetFolder, createdParentIds };
}
