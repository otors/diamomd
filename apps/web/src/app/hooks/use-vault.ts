import type { VaultNode } from "@diamomd/shared/vaults";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/notes-api";
import { listVaultNodes } from "@/lib/vaults-api";

export type VaultInfo = {
  id: string;
  displayName: string;
};

export type OpenVaultResult =
  | {
      status?: "ready";
      vault: VaultInfo;
      canEdit: boolean;
      isOwner?: boolean;
      hasTree?: boolean;
      standaloneNode?: VaultNode;
    }
  | { status: "locked" };

export type OpenVault = (signal: AbortSignal) => Promise<OpenVaultResult>;

export type VaultLoad =
  | {
      status: "ready";
      vault: VaultInfo;
      canEdit: boolean;
      isOwner?: boolean;
      hasTree?: boolean;
      standaloneNode?: VaultNode;
      nodes: VaultNode[];
    }
  | { status: "locked" }
  | { status: "error"; message: string };

export type VaultState = {
  status: "loading" | "ready" | "locked" | "error" | "not_found";
  vault: VaultInfo | null;
  canEdit: boolean;
  isOwner: boolean;
  hasTree?: boolean;
  standaloneNode?: VaultNode;
  treeVersion?: number;
  nodes: VaultNode[];
  error: string | null;
  retry: () => void;
  addNodes: (newNodes: readonly VaultNode[]) => void;
  replaceChildren?: (parentId: string, newChildren: readonly VaultNode[]) => void;
  updateNode: (id: string, patch: { name: string; displayName: string }) => void;
  removeNodes: (rootId: string) => void;
};

function describeVaultError(error: unknown): string {
  if (error instanceof ApiError && error.code === "INVALID_PATH") return error.message;
  return "Couldn't open this vault.";
}

/** Rethrows a 404 `ApiError` so the caller can treat it as not found; any other failure becomes an error result. */
export async function fetchVault(open: OpenVault, signal: AbortSignal): Promise<VaultLoad> {
  try {
    const opened = await open(signal);
    if (opened.status === "locked") return { status: "locked" };
    const { vault, canEdit, isOwner, standaloneNode } = opened;
    const hasTree = opened.hasTree ?? true;
    const nodes = hasTree ? (await listVaultNodes(vault.id, signal)).nodes : [];
    return {
      status: "ready",
      vault: { id: vault.id, displayName: vault.displayName },
      canEdit,
      isOwner: Boolean(isOwner),
      hasTree,
      ...(standaloneNode ? { standaloneNode } : {}),
      nodes,
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw error;
    return { status: "error", message: describeVaultError(error) };
  }
}

const nodesOf = (load: VaultLoad | null) => (load?.status === "ready" ? load.nodes : []);

/** Keeps the vault tree editable locally, starting from `load` and starting over whenever `load` changes. */
export function useVaultState(load: VaultLoad | null, retry: () => void): VaultState {
  const [trackedLoad, setTrackedLoad] = useState(load);
  const [treeVersion, setTreeVersion] = useState(0);
  const [nodes, setNodes] = useState(() => nodesOf(load));
  if (trackedLoad !== load) {
    setTrackedLoad(load);
    setTreeVersion((v) => v + 1);
    setNodes(nodesOf(load));
  }

  const addNodes = useCallback((newNodes: readonly VaultNode[]) => {
    if (newNodes.length === 0) return;
    setNodes((current) => {
      const existingIds = new Set(current.map((node) => node.id));
      const toAdd = newNodes.filter((node) => !existingIds.has(node.id));
      return toAdd.length === 0 ? current : [...current, ...toAdd];
    });
  }, []);

  const replaceChildren = useCallback((parentId: string, newChildren: readonly VaultNode[]) => {
    setNodes((current) => {
      const newChildIds = new Set(newChildren.map((node) => node.id));
      const kept = current.filter((node) => node.parentId !== parentId && !newChildIds.has(node.id));
      return [...kept, ...newChildren];
    });
  }, []);

  const updateNode = useCallback((id: string, patch: { name: string; displayName: string }) => {
    setNodes((current) =>
      current.map((node) => (node.id === id ? { ...node, name: patch.name, displayName: patch.displayName } : node)),
    );
  }, []);

  const removeNodes = useCallback((rootId: string) => {
    setNodes((current) => {
      const toRemove = new Set<string>([rootId]);
      let added = true;
      while (added) {
        added = false;
        for (const node of current) {
          if (node.parentId && toRemove.has(node.parentId) && !toRemove.has(node.id)) {
            toRemove.add(node.id);
            added = true;
          }
        }
      }
      return current.filter((node) => !toRemove.has(node.id));
    });
  }, []);

  const actions = { retry, addNodes, replaceChildren, updateNode, removeNodes };
  if (!load)
    return {
      status: "loading",
      vault: null,
      canEdit: false,
      isOwner: false,
      hasTree: false,
      nodes: [],
      error: null,
      ...actions,
    };
  if (load.status === "locked")
    return {
      status: "locked",
      vault: null,
      canEdit: false,
      isOwner: false,
      hasTree: false,
      nodes: [],
      error: null,
      ...actions,
    };
  if (load.status === "error") {
    return {
      status: "error",
      vault: null,
      canEdit: false,
      isOwner: false,
      hasTree: false,
      nodes: [],
      error: load.message,
      ...actions,
    };
  }
  return {
    status: "ready",
    vault: load.vault,
    canEdit: load.canEdit,
    isOwner: Boolean(load.isOwner),
    hasTree: load.hasTree ?? true,
    ...(load.standaloneNode ? { standaloneNode: load.standaloneNode } : {}),
    treeVersion,
    nodes,
    error: null,
    ...actions,
  };
}

type Fetched = { key: string; load: VaultLoad | "not_found" };

const INVALID_VAULT_NAME: VaultLoad = { status: "error", message: "Invalid vault name." };

/** `vaultKey` names the vault being shown; `open` must keep its identity while the key is the same. */
export function useVault(vaultKey: string, open: OpenVault): VaultState {
  const [attempt, setAttempt] = useState(0);
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const requestKey = `${vaultKey}#${attempt}`;

  useEffect(() => {
    if (!vaultKey) return;

    const controller = new AbortController();
    const key = requestKey;

    fetchVault(open, controller.signal)
      .then((load) => {
        if (!controller.signal.aborted) setFetched({ key, load });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFetched({ key, load: "not_found" });
      });

    return () => controller.abort();
  }, [vaultKey, requestKey, open]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  const current = fetched?.key === requestKey ? fetched.load : null;
  const state = useVaultState(!vaultKey ? INVALID_VAULT_NAME : current === "not_found" ? null : current, retry);
  return current === "not_found" ? { ...state, status: "not_found" } : state;
}
