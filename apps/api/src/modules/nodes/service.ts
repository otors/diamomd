import { validateName } from "@diamomd/shared/names";
import type { RenameNodeResponse } from "@diamomd/shared/vaults";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { DrizzleDatabase } from "../../db/client.js";
import { nodes } from "../../db/schema.js";

const UNIQUE_VIOLATION = "23505";

export type RenameNodeResult =
  { status: "ok"; node: RenameNodeResponse } | { status: "not_found" } | { status: "conflict" };

function getPgErrorCode(error: unknown): string | undefined {
  const err = error as { code?: string; cause?: { code?: string } };
  return err.cause?.code ?? err.code;
}

export async function renameNode(db: DrizzleDatabase, nodeId: string, rawName: string): Promise<RenameNodeResult> {
  const parsed = validateName(rawName);
  if (!parsed.ok) throw new Error(`Invalid node name passed to renameNode: ${parsed.error.message}`);

  try {
    const [updated] = await db
      .update(nodes)
      .set({ name: parsed.name, displayName: parsed.displayName })
      .where(and(eq(nodes.id, nodeId), isNull(nodes.ownerId), isNotNull(nodes.parentId)))
      .returning({ id: nodes.id, name: nodes.name, displayName: nodes.displayName });

    if (!updated) return { status: "not_found" };
    return { status: "ok", node: updated };
  } catch (error) {
    if (getPgErrorCode(error) === UNIQUE_VIOLATION) return { status: "conflict" };
    throw error;
  }
}
