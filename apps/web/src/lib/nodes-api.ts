import { API_PREFIX } from "@diamomd/shared";
import {
  listVaultNodesResponseSchema,
  nodeAccessResponseSchema,
  nodeAccessSettingsResponseSchema,
  nodeAccessTreeResponseSchema,
  renameNodeResponseSchema,
  vaultNodeSchema,
  type AccessMode,
  type AllowlistLevel,
  type CreateNodeBody,
  type ListVaultNodesResponse,
  type NodeAccessResponse,
  type NodeAccessSettingsResponse,
  type NodeAccessTreeResponse,
  type RenameNodeResponse,
  type SecretLevel,
  type VaultNode,
} from "@diamomd/shared/vaults";
import { readError } from "./notes-api";

/** Lists direct accessible children of an owned node. */
export async function listNodeChildren(nodeId: string, signal?: AbortSignal): Promise<ListVaultNodesResponse> {
  const response = await fetch(`${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/children`, { signal });
  if (!response.ok) throw await readError(response);
  return listVaultNodesResponseSchema.parse(await response.json());
}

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

/** Fetches an owned node's own and effective access settings (owner only). */
export async function getNodeAccessSettings(nodeId: string, signal?: AbortSignal): Promise<NodeAccessSettingsResponse> {
  const response = await fetch(`${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/access`, { signal });
  if (!response.ok) throw await readError(response);
  return nodeAccessSettingsResponseSchema.parse(await response.json());
}

/** Fetches the full Treasure tree with each node's effective access mode and source (owner only). */
export async function getNodeAccessTree(nodeId: string, signal?: AbortSignal): Promise<NodeAccessTreeResponse> {
  const response = await fetch(`${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/access/tree`, { signal });
  if (!response.ok) throw await readError(response);
  return nodeAccessTreeResponseSchema.parse(await response.json());
}

/** Sets an owned node's own access mode (owner only). */
export async function setNodeAccessMode(
  nodeId: string,
  mode: AccessMode,
  signal?: AbortSignal,
): Promise<NodeAccessResponse> {
  const response = await fetch(`${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/access`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode }),
    signal,
  });
  if (!response.ok) throw await readError(response);
  return nodeAccessResponseSchema.parse(await response.json());
}

/** Clears an owned node's own access settings so it inherits again (owner only). */
export async function clearNodeAccessMode(nodeId: string, signal?: AbortSignal): Promise<void> {
  const response = await fetch(`${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/access`, {
    method: "DELETE",
    signal,
  });
  if (!response.ok) throw await readError(response);
}

/** Adds a user to an owned node's read-only or read-write allowlist (owner only). */
export async function addNodeAllowlistUser(
  nodeId: string,
  level: AllowlistLevel,
  username: string,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(
    `${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/access/allowlists/${encodeURIComponent(level)}/${encodeURIComponent(username)}`,
    { method: "PUT", signal },
  );
  if (!response.ok) throw await readError(response);
}

/** Removes a user from an owned node's read-only or read-write allowlist (owner only). */
export async function removeNodeAllowlistUser(
  nodeId: string,
  level: AllowlistLevel,
  username: string,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(
    `${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/access/allowlists/${encodeURIComponent(level)}/${encodeURIComponent(username)}`,
    { method: "DELETE", signal },
  );
  if (!response.ok) throw await readError(response);
}

/** Sets or replaces an owned node's read-only or read-write secret (owner only). */
export async function setNodeAccessSecret(
  nodeId: string,
  level: SecretLevel,
  secret: string,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(
    `${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/access/secrets/${encodeURIComponent(level)}`,
    {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret }),
      signal,
    },
  );
  if (!response.ok) throw await readError(response);
}

/** Removes an owned node's read-only or read-write secret (owner only). */
export async function removeNodeAccessSecret(nodeId: string, level: SecretLevel, signal?: AbortSignal): Promise<void> {
  const response = await fetch(
    `${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/access/secrets/${encodeURIComponent(level)}`,
    {
      method: "DELETE",
      signal,
    },
  );
  if (!response.ok) throw await readError(response);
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
