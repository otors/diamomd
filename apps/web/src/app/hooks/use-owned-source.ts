import { canonicalize, validateName } from "@diamomd/shared/names";
import type { NodeSource } from "@/app/node-source";
import { createNode } from "@/lib/nodes-api";
import { ApiError, createSyncTicket } from "@/lib/notes-api";
import { getUserProfile } from "@/lib/users-api";
import { useAnonymousNote } from "./use-anonymous-note";
import { findNodeByPath } from "./use-resolve-note";
import { useVaultState, type OpenVault, type VaultLoad } from "./use-vault";

const joinPath = (parentPath: string | undefined, name: string) => (parentPath ? `${parentPath}/${name}` : name);

function describeCreateError(error: unknown): string {
  if (error instanceof ApiError && error.status < 500) {
    if (error.code === "NAME_CONFLICT") return "Something with this name already exists here.";
    return error.message;
  }
  return "Couldn't create this item. Check your connection and try again.";
}

const notYet = async (): Promise<never> => {
  throw new Error("Renaming and deleting Treasures and Gems is coming soon.");
};

export function openTreasure(username: string, treasureName: string): OpenVault {
  return async (signal) => {
    const profile = await getUserProfile(username, signal);
    const treasure = profile.treasures.find((candidate) => candidate.name === canonicalize(treasureName));
    if (!treasure) throw new ApiError("This Treasure doesn't exist.", 404, "VAULT_NOT_FOUND");
    return {
      vault: { id: treasure.id, displayName: treasure.displayName },
      canEdit: profile.canCreateTreasure,
      isOwner: profile.canCreateTreasure,
    };
  };
}

export function useOwnedSource(load: VaultLoad, retry: () => void, subPath: string): NodeSource {
  const vault = useVaultState(load, retry);

  const vaultId = vault.vault?.id;
  const node = vaultId && subPath ? findNodeByPath(vault.nodes, vaultId, subPath) : null;
  const noteController = useAnonymousNote({ noteId: node && !node.isFolder ? node.id : null });

  const note: NodeSource["note"] =
    vault.status === "error"
      ? { load: { status: "error", message: vault.error ?? "Couldn't open this Treasure." }, retry: vault.retry }
      : !subPath
        ? { load: { status: "idle" }, retry: noteController.retry }
        : !node
          ? { load: { status: "not_found" }, retry: vault.retry }
          : node.isFolder
            ? { load: { status: "error", message: "This path is a folder" }, retry: vault.retry }
            : noteController;

  async function create(parentPath: string | undefined, name: string, isFolder: boolean) {
    if (!vaultId) throw new Error("The Treasure is still loading.");
    const parsed = validateName(name);
    if (!parsed.ok) throw new Error(parsed.error.message);

    const parentId = parentPath ? findNodeByPath(vault.nodes, vaultId, parentPath)?.id : vaultId;
    if (!parentId) throw new Error("The parent of this item no longer exists.");

    try {
      const created = await createNode({ parentId, name, isFolder });
      vault.addNodes([created]);
      return joinPath(parentPath, created.displayName);
    } catch (error) {
      throw new Error(describeCreateError(error), { cause: error });
    }
  }

  return {
    vault,
    isOwner: vault.isOwner,
    note,
    requestSyncTicket: createSyncTicket,
    createNote: (parentPath, name) => create(parentPath, name, false),
    createFolder: (parentPath, name) => create(parentPath, name, true),
    rename: notYet,
    remove: notYet,
  };
}
