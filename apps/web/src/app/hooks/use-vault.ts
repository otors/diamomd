import type { VaultNode } from "@diamomd/shared/vaults";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/notes-api";
import { listVaultNodes, openVault } from "@/lib/vaults-api";

export type VaultInfo = {
  id: string;
  displayName: string;
};

export type VaultState = {
  status: "loading" | "ready" | "error";
  vault: VaultInfo | null;
  nodes: VaultNode[];
  error: string | null;
  retry: () => void;
  addNodes: (newNodes: readonly VaultNode[]) => void;
  updateNode: (id: string, patch: { name: string; displayName: string }) => void;
  removeNodes: (rootId: string) => void;
};

type VaultLoaded =
  | { key: string; status: "ready"; vault: VaultInfo; nodes: VaultNode[] }
  | { key: string; status: "error"; message: string };

function describeVaultError(error: unknown): string {
  if (error instanceof ApiError && error.code === "INVALID_PATH") return error.message;
  return "Couldn't open this vault. Check that the API is running and try again.";
}

export function useVault(vaultName: string): VaultState {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<VaultLoaded | null>(null);
  const requestKey = `${vaultName}#${attempt}`;

  useEffect(() => {
    if (!vaultName) return;

    const controller = new AbortController();
    const key = requestKey;

    openVault(vaultName, controller.signal)
      .then(async (vault) => {
        if (controller.signal.aborted) return;
        const { nodes } = await listVaultNodes(vault.id, controller.signal);
        if (controller.signal.aborted) return;
        setLoaded({
          key,
          status: "ready",
          vault: { id: vault.id, displayName: vault.displayName },
          nodes,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ key, status: "error", message: describeVaultError(error) });
      });

    return () => controller.abort();
  }, [vaultName, requestKey]);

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

  if (!vaultName) {
    return {
      status: "error",
      vault: null,
      nodes: [],
      error: "Invalid vault name.",
      retry,
      addNodes,
      updateNode,
      removeNodes,
    };
  }

  if (loaded?.key !== requestKey) {
    return { status: "loading", vault: null, nodes: [], error: null, retry, addNodes, updateNode, removeNodes };
  }

  if (loaded.status === "error") {
    return { status: "error", vault: null, nodes: [], error: loaded.message, retry, addNodes, updateNode, removeNodes };
  }

  return {
    status: "ready",
    vault: loaded.vault,
    nodes: loaded.nodes,
    error: null,
    retry,
    addNodes,
    updateNode,
    removeNodes,
  };
}
