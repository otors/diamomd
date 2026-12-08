import type { VaultNode } from "@diamomd/shared/vaults";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/notes-api";
import { listVaultNodes } from "@/lib/vaults-api";

export type VaultInfo = {
  id: string;
  displayName: string;
};

export type OpenVault = (signal: AbortSignal) => Promise<{ vault: VaultInfo; canEdit: boolean }>;

export type VaultState = {
  status: "loading" | "ready" | "error" | "not_found";
  vault: VaultInfo | null;
  canEdit: boolean;
  nodes: VaultNode[];
  error: string | null;
  retry: () => void;
  addNodes: (newNodes: readonly VaultNode[]) => void;
  updateNode: (id: string, patch: { name: string; displayName: string }) => void;
  removeNodes: (rootId: string) => void;
};

type VaultLoaded =
  | { key: string; status: "ready"; vault: VaultInfo; canEdit: boolean; nodes: VaultNode[] }
  | { key: string; status: "error"; message: string }
  | { key: string; status: "not_found" };

function describeVaultError(error: unknown): string {
  if (error instanceof ApiError && error.code === "INVALID_PATH") return error.message;
  return "Couldn't open this vault.";
}

/** `vaultKey` names the vault being shown; `open` must keep its identity while the key is the same. */
export function useVault(vaultKey: string, open: OpenVault): VaultState {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<VaultLoaded | null>(null);
  const requestKey = `${vaultKey}#${attempt}`;

  useEffect(() => {
    if (!vaultKey) return;

    const controller = new AbortController();
    const key = requestKey;

    open(controller.signal)
      .then(async ({ vault, canEdit }) => {
        if (controller.signal.aborted) return;
        const { nodes } = await listVaultNodes(vault.id, controller.signal);
        if (controller.signal.aborted) return;
        setLoaded({
          key,
          status: "ready",
          vault: { id: vault.id, displayName: vault.displayName },
          canEdit,
          nodes,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) setLoaded({ key, status: "not_found" });
        else setLoaded({ key, status: "error", message: describeVaultError(error) });
      });

    return () => controller.abort();
  }, [vaultKey, requestKey, open]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  const addNodes = useCallback(
    (newNodes: readonly VaultNode[]) => {
      if (newNodes.length === 0) return;
      setLoaded((current) => {
        if (!current || current.key !== requestKey || current.status !== "ready") return current;
        const existingIds = new Set(current.nodes.map((node) => node.id));
        const toAdd = newNodes.filter((node) => !existingIds.has(node.id));
        if (toAdd.length === 0) return current;
        return { ...current, nodes: [...current.nodes, ...toAdd] };
      });
    },
    [requestKey],
  );

  const updateNode = useCallback(
    (id: string, patch: { name: string; displayName: string }) => {
      setLoaded((current) => {
        if (!current || current.key !== requestKey || current.status !== "ready") return current;
        return {
          ...current,
          nodes: current.nodes.map((node) =>
            node.id === id ? { ...node, name: patch.name, displayName: patch.displayName } : node,
          ),
        };
      });
    },
    [requestKey],
  );

  const removeNodes = useCallback(
    (rootId: string) => {
      setLoaded((current) => {
        if (!current || current.key !== requestKey || current.status !== "ready") return current;
        const toRemove = new Set<string>([rootId]);
        let added = true;
        while (added) {
          added = false;
          for (const node of current.nodes) {
            if (node.parentId && toRemove.has(node.parentId) && !toRemove.has(node.id)) {
              toRemove.add(node.id);
              added = true;
            }
          }
        }
        return {
          ...current,
          nodes: current.nodes.filter((node) => !toRemove.has(node.id)),
        };
      });
    },
    [requestKey],
  );

  if (!vaultKey) {
    return {
      status: "error",
      vault: null,
      canEdit: false,
      nodes: [],
      error: "Invalid vault name.",
      retry,
      addNodes,
      updateNode,
      removeNodes,
    };
  }

  if (loaded?.key !== requestKey) {
    return {
      status: "loading",
      vault: null,
      canEdit: false,
      nodes: [],
      error: null,
      retry,
      addNodes,
      updateNode,
      removeNodes,
    };
  }

  if (loaded.status !== "ready") {
    return {
      status: loaded.status,
      vault: null,
      canEdit: false,
      nodes: [],
      error: loaded.status === "error" ? loaded.message : null,
      retry,
      addNodes,
      updateNode,
      removeNodes,
    };
  }

  return {
    status: "ready",
    vault: loaded.vault,
    canEdit: loaded.canEdit,
    nodes: loaded.nodes,
    error: null,
    retry,
    addNodes,
    updateNode,
    removeNodes,
  };
}
