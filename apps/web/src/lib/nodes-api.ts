import { renameNodeResponseSchema, type RenameNodeResponse } from "@diamomd/shared/vaults";
import { readError } from "./notes-api";

/** Renames an anonymous note or folder. `name` is plain text (not percent-encoded). */
export async function renameNode(nodeId: string, name: string, signal?: AbortSignal): Promise<RenameNodeResponse> {
  const response = await fetch(`/nodes/${encodeURIComponent(nodeId)}`, {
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
  const response = await fetch(`/nodes/${encodeURIComponent(nodeId)}`, {
    method: "DELETE",
    signal,
  });
  if (!response.ok) throw await readError(response);
}
