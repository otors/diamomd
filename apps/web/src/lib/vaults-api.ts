import { API_PREFIX } from "@diamomd/shared";
import {
  createVaultFolderResponseSchema,
  listVaultNodesResponseSchema,
  openNoteResponseSchema,
  openVaultResponseSchema,
  type CreateVaultFolderResponse,
  type ListVaultNodesResponse,
  type OpenVaultResponse,
} from "@diamomd/shared/vaults";
import type { OpenNoteResponse } from "@diamomd/shared/notes";
import { readError } from "./notes-api";

function encodePathSegments(relativePath: string): string {
  return relativePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/** Opens (and creates, when missing) an anonymous root vault by name. */
export async function openVault(name: string, signal?: AbortSignal): Promise<OpenVaultResponse> {
  const response = await fetch(`${API_PREFIX}/vaults/open`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: encodeURIComponent(name) }),
    signal,
  });
  if (!response.ok) throw await readError(response);
  return openVaultResponseSchema.parse(await response.json());
}

/** Lists all descendant nodes (folders and notes) inside an anonymous vault. */
export async function listVaultNodes(vaultId: string, signal?: AbortSignal): Promise<ListVaultNodesResponse> {
  const response = await fetch(`${API_PREFIX}/vaults/${encodeURIComponent(vaultId)}/nodes`, { signal });
  if (!response.ok) throw await readError(response);
  return listVaultNodesResponseSchema.parse(await response.json());
}

/** Opens (and creates, when missing) a note inside a vault at a relative path. */
export async function openVaultNote(
  vaultId: string,
  relativePath: string,
  signal?: AbortSignal,
): Promise<OpenNoteResponse> {
  const response = await fetch(`${API_PREFIX}/vaults/${encodeURIComponent(vaultId)}/notes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: encodePathSegments(relativePath) }),
    signal,
  });
  if (!response.ok) throw await readError(response);
  return openNoteResponseSchema.parse(await response.json());
}

/** Creates a folder (and missing parent folders) inside a vault at a relative path. */
export async function createVaultFolder(
  vaultId: string,
  relativePath: string,
  signal?: AbortSignal,
): Promise<CreateVaultFolderResponse> {
  const response = await fetch(`${API_PREFIX}/vaults/${encodeURIComponent(vaultId)}/folders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: encodePathSegments(relativePath) }),
    signal,
  });
  if (!response.ok) throw await readError(response);
  return createVaultFolderResponseSchema.parse(await response.json());
}
