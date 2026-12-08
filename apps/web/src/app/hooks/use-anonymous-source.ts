import { canonicalize } from "@diamomd/shared/names";
import { useCallback } from "react";
import type { NodeSource } from "@/app/node-source";
import { deleteNode, renameNode } from "@/lib/nodes-api";
import { ApiError, createSyncTicket } from "@/lib/notes-api";
import { createVaultFolder, listVaultNodes, openVault } from "@/lib/vaults-api";
import { useAnonymousNote } from "./use-anonymous-note";
import { useResolveNote } from "./use-resolve-note";
import { useVault } from "./use-vault";

export const ANONYMOUS_DEFAULT_NOTE = "Welcome";

const joinPath = (parentPath: string | undefined, name: string) => (parentPath ? `${parentPath}/${name}` : name);

export function useAnonymousSource(root: string, subPath: string): NodeSource {
  const open = useCallback(
    async (signal: AbortSignal) => ({ vault: await openVault(root, signal), canEdit: true }),
    [root],
  );
  const vault = useVault(root, open);
  const resolved = useResolveNote({ vault, subPath });
  const noteController = useAnonymousNote({ noteId: resolved.status === "ready" ? resolved.noteId : null });

  const note: NodeSource["note"] =
    vault.status === "error"
      ? { load: { status: "error", message: vault.error ?? "Couldn't open this vault." }, retry: vault.retry }
      : resolved.status === "error"
        ? {
            load: {
              status: "error",
              message: resolved.error ?? "Couldn't open this note.",
              fallbackSubPath: resolved.isFolderError ? ANONYMOUS_DEFAULT_NOTE : undefined,
            },
            retry: resolved.retry,
          }
        : resolved.status === "not_found"
          ? { load: { status: "not_found" }, retry: resolved.retry }
          : vault.status === "loading" || resolved.status === "loading" || resolved.status === "idle"
            ? { load: { status: "loading" }, retry: noteController.retry }
            : noteController;

  return {
    vault,
    note,
    requestSyncTicket: createSyncTicket,

    createNote: async (parentPath, name) => joinPath(parentPath, name),

    createFolder: async (parentPath, name) => {
      const vaultId = vault.vault?.id;
      if (!vaultId) throw new Error("The vault is still loading.");
      try {
        const created = await createVaultFolder(vaultId, joinPath(parentPath, name));
        if (created.displayPath.length === 1) {
          const displayName = created.displayPath[0]!;
          vault.addNodes([
            {
              id: created.id,
              name: canonicalize(displayName),
              displayName,
              extension: "md",
              parentId: vaultId,
              isFolder: true,
            },
          ]);
        } else {
          const { nodes } = await listVaultNodes(vaultId);
          vault.addNodes(nodes);
        }
        return created.displayPath.join("/");
      } catch (error) {
        if (error instanceof ApiError && (error.code === "NAME_CONFLICT" || error.status === 409)) {
          throw new Error("A note with this name already exists", { cause: error });
        }
        const message = error instanceof ApiError && error.status < 500 ? error.message : "Couldn't create folder.";
        throw new Error(message, { cause: error });
      }
    },

    rename: async (nodeId, name) => {
      try {
        const updated = await renameNode(nodeId, name);
        return {
          displayName: updated.displayName,
          commit: () => vault.updateNode(updated.id, { name: updated.name, displayName: updated.displayName }),
        };
      } catch (error) {
        if (error instanceof ApiError && error.code === "NAME_CONFLICT") {
          throw new Error("An item with this name already exists in this folder", { cause: error });
        }
        if (error instanceof ApiError && error.code === "NODE_NOT_FOUND")
          throw new Error("This item no longer exists.", { cause: error });
        throw new Error("Couldn't rename this item.", { cause: error });
      }
    },

    remove: async (nodeId) => {
      try {
        await deleteNode(nodeId);
      } catch (error) {
        const alreadyGone = error instanceof ApiError && error.status === 404 && error.code === "NODE_NOT_FOUND";
        if (!alreadyGone) throw new Error("Couldn't delete this item.", { cause: error });
      }
      vault.removeNodes(nodeId);
    },
  };
}
