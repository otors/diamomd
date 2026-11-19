import type { ParsedName } from "@diamomd/shared/names";
import type { OpenVaultResponse } from "@diamomd/shared/vaults";
import type { DrizzleDatabase } from "../../db/client.js";
import { findOrCreateSegment } from "../nodes/segments.js";

export async function openVault(db: DrizzleDatabase, segment: ParsedName): Promise<OpenVaultResponse> {
  return db.transaction((tx) => findOrCreateSegment(tx, segment, null));
}
