import { canonicalize, validateName } from "@diamomd/shared/names";
import type { ResolvePathResponse } from "@diamomd/shared/vaults";
import { useCallback, useEffect, useState } from "react";
import type { NodeSource } from "@/app/node-source";
import { createNode } from "@/lib/nodes-api";
import { ApiError, createSyncTicket } from "@/lib/notes-api";
import { resolveTreasurePath } from "@/lib/secret-unlock-api";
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

export function openTreasure(username: string, treasureName: string, subPath?: string): OpenVault {
  return async (signal) => {
    const profile = await getUserProfile(username, signal);
    const treasure = profile.treasures.find((candidate) => candidate.name === canonicalize(treasureName));
    if (treasure) {
      return {
        vault: { id: treasure.id, displayName: treasure.displayName },
        canEdit: profile.canCreateTreasure,
        isOwner: profile.canCreateTreasure,
      };
    }

    // Private treasures are filtered from getUserProfile; when a subpath is provided, resolve it directly
    // so a public note inside a private treasure can still open without exposing the treasure root.
    const resolved = await resolveTreasurePath(username, treasureName, subPath || undefined, signal);
    if (!resolved) throw new ApiError("This Treasure doesn't exist.", 404, "VAULT_NOT_FOUND");
    if (resolved.status === "locked") return { status: "locked" };

    if (subPath) {
      return {
        vault: { id: resolved.node.id, displayName: treasureName },
        canEdit: resolved.access.level === "write",
        isOwner: resolved.access.isOwner,
        hasTree: false,
        standaloneNode: resolved.node,
      };
    }

    return {
      vault: { id: resolved.node.id, displayName: resolved.node.displayName },
      canEdit: resolved.access.level === "write",
      isOwner: resolved.access.isOwner,
    };
  };
}

type ResolvedPathState =
  | { key: string; outcome: "not_found" }
  | { key: string; outcome: "error"; message: string }
  | { key: string; outcome: "resolved"; data: ResolvePathResponse };

export type PathAccessInfo = {
  nodeId: string;
  level: "read" | "write";
  canRaiseWithSecret: boolean;
};

export type OwnedSource = NodeSource & {
  locked: boolean;
  pathAccess: PathAccessInfo | null;
  refreshPath: () => void;
};

export function useOwnedSource(
  load: VaultLoad,
  retry: () => void,
  subPath: string,
  target?: { username: string; treasure: string },
): OwnedSource {
  const vault = useVaultState(load, retry);
  const [resolveAttempt, setResolveAttempt] = useState(0);
  const [resolvedState, setResolvedState] = useState<ResolvedPathState | null>(null);

  const vaultId = vault.vault?.id;
  const node = vaultId && subPath ? findNodeByPath(vault.nodes, vaultId, subPath) : null;

  const targetUsername = target?.username;
  const targetTreasure = target?.treasure;
  const shouldResolve =
    vault.status === "ready" && !vault.isOwner && Boolean(subPath) && Boolean(targetUsername && targetTreasure);
  const resolveKey = shouldResolve ? `${targetUsername}/${targetTreasure}/${subPath}#${resolveAttempt}` : "";

  useEffect(() => {
    if (!shouldResolve || !targetUsername || !targetTreasure) return;
    const controller = new AbortController();
    const key = resolveKey;

    resolveTreasurePath(targetUsername, targetTreasure, subPath, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data) {
          setResolvedState({ key, outcome: "not_found" });
          return;
        }
        setResolvedState({ key, outcome: "resolved", data });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setResolvedState({ key, outcome: "error", message: "Couldn't open this note." });
      });

    return () => {
      controller.abort();
    };
  }, [shouldResolve, targetUsername, targetTreasure, subPath, resolveKey]);

  const currentResolve = shouldResolve && resolvedState?.key === resolveKey ? resolvedState : null;
  const resolvedOk =
    currentResolve?.outcome === "resolved" && currentResolve.data.status === "ok" ? currentResolve.data : null;

  const effectiveNoteId =
    node && !node.isFolder ? node.id : resolvedOk && !resolvedOk.node.isFolder ? resolvedOk.node.id : null;
  const noteController = useAnonymousNote({ noteId: effectiveNoteId });

  const locked =
    vault.status === "locked" || (currentResolve?.outcome === "resolved" && currentResolve.data.status === "locked");

  const refreshPath = useCallback(() => {
    setResolveAttempt((n) => n + 1);
    vault.retry();
  }, [vault]);

  const note: NodeSource["note"] =
    vault.status === "error"
      ? { load: { status: "error", message: vault.error ?? "Couldn't open this Treasure." }, retry: vault.retry }
      : vault.status === "locked"
        ? { load: { status: "idle" }, retry: refreshPath }
        : !subPath
          ? { load: { status: "idle" }, retry: noteController.retry }
          : shouldResolve && !currentResolve
            ? { load: { status: "loading" }, retry: refreshPath }
            : currentResolve?.outcome === "not_found"
              ? { load: { status: "not_found" }, retry: refreshPath }
              : currentResolve?.outcome === "error"
                ? { load: { status: "error", message: currentResolve.message }, retry: refreshPath }
                : locked
                  ? { load: { status: "idle" }, retry: refreshPath }
                  : !node && !resolvedOk
                    ? { load: { status: "not_found" }, retry: vault.retry }
                    : (node?.isFolder ?? resolvedOk?.node.isFolder)
                      ? { load: { status: "error", message: "This path is a folder" }, retry: vault.retry }
                      : noteController;

  const pathAccess: PathAccessInfo | null = resolvedOk
    ? {
        nodeId: resolvedOk.node.id,
        level: resolvedOk.access.level,
        canRaiseWithSecret: resolvedOk.access.canRaiseWithSecret,
      }
    : null;

  const canEditNote = Boolean(vault.isOwner) || (pathAccess ? pathAccess.level === "write" : vault.canEdit);

  async function create(parentPath: string | undefined, name: string, isFolder: boolean, explicitParentId?: string) {
    if (!vaultId) throw new Error("The Treasure is still loading.");
    if (vault.hasTree === false && !explicitParentId) {
      throw new Error("Creating items is unavailable without the Treasure tree.");
    }
    const parsed = validateName(name);
    if (!parsed.ok) throw new Error(parsed.error.message);

    const parentId = explicitParentId ?? (parentPath ? findNodeByPath(vault.nodes, vaultId, parentPath)?.id : vaultId);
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
    canEditNote,
    note,
    locked,
    pathAccess,
    refreshPath,
    requestSyncTicket: createSyncTicket,
    createNote: (parentPath, name, parentId) => create(parentPath, name, false, parentId),
    createFolder: (parentPath, name, parentId) => create(parentPath, name, true, parentId),
    rename: notYet,
    remove: notYet,
  };
}
