import { API_PREFIX } from "@diamomd/shared";
import {
  renameNodeResponseSchema,
  vaultNodeSchema,
  type CreateNodeBody,
  type RenameNodeResponse,
  type VaultNode,
} from "@diamomd/shared/vaults";
import { readError } from "./notes-api";

/** Creates an owned node under `parentId`, or a Treasure for the signed-in user when `parentId` is null. */
export async function createNode(body: CreateNodeBody, signal?: AbortSignal): Promise<VaultNode> {
  const response = await fetch(`${API_PREFIX}/nodes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw await readError(response);
  return vaultNodeSchema.parse(await response.json());
}

/** Renames an anonymous note or folder. `name` is plain text (not percent-encoded). */
export async function renameNode(nodeId: string, name: string, signal?: AbortSignal): Promise<RenameNodeResponse> {
  const response = await fetch(`${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
    signal,
  });
  if (!response.ok) throw await readError(response);
  return renameNodeResponseSchema.parse(await response.json());
}

/** Deletes an anonymous note or folder (and all its descendants). */
export async function deleteNode(nodeId: string, signal?: AbortSignal): Promise<void> {
  const response = await fetch(`${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}`, {
    method: "DELETE",
    signal,
  });
  if (!response.ok) throw await readError(response);
}
