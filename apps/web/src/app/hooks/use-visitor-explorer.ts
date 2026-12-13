import { EXPLORER_MAX_DEPTH, type VaultNode } from "@diamomd/shared/vaults";
import { useCallback, useEffect, useState } from "react";
import { listNodeChildren } from "@/lib/nodes-api";
import { ApiError } from "@/lib/notes-api";

export type FolderLoadState =
  { status: "idle" } | { status: "loading" } | { status: "ready" } | { status: "error"; message: string };

const IDLE_STATE: FolderLoadState = { status: "idle" };

export type VisitorFolderLoader = {
  getState: (folderId: string) => FolderLoadState;
  load: (folderId: string, options?: { depth?: number; force?: boolean }) => Promise<void>;
  setOnNodes: (onNodes: (nodes: readonly VaultNode[]) => void) => void;
  setOnReplaceChildren: (onReplace: ((folderId: string, nodes: readonly VaultNode[]) => void) | undefined) => void;
  reset: () => void;
};

export function createVisitorFolderLoader({
  fetchChildren = (folderId: string, signal: AbortSignal) => listNodeChildren(folderId, signal).then((r) => r.nodes),
  onNodes = () => {},
  onReplaceChildren,
  onStatesChange,
  maxDepth = EXPLORER_MAX_DEPTH,
}: {
  fetchChildren?: (folderId: string, signal: AbortSignal) => Promise<VaultNode[]>;
  onNodes?: (nodes: readonly VaultNode[]) => void;
  onReplaceChildren?: (folderId: string, nodes: readonly VaultNode[]) => void;
  onStatesChange: (states: Record<string, FolderLoadState>) => void;
  maxDepth?: number;
}): VisitorFolderLoader {
  let states: Record<string, FolderLoadState> = {};
  let currentOnNodes = onNodes;
  let currentOnReplace = onReplaceChildren;
  const controllers = new Map<string, AbortController>();
  const tokens = new Map<string, number>();
  let nextToken = 1;
  let active = true;

  function setFolderState(folderId: string, next: FolderLoadState) {
    states = { ...states, [folderId]: next };
    onStatesChange(states);
  }

  function reset() {
    active = false;
    for (const controller of controllers.values()) {
      controller.abort();
    }
    controllers.clear();
    tokens.clear();
    states = {};
    onStatesChange(states);
    active = true;
  }

  async function load(folderId: string, options?: { depth?: number; force?: boolean }) {
    if (!active) return;
    if ((options?.depth ?? 0) >= maxDepth) return;

    const current = states[folderId];
    if (!options?.force && (current?.status === "loading" || current?.status === "ready")) {
      return;
    }

    controllers.get(folderId)?.abort();
    const controller = new AbortController();
    controllers.set(folderId, controller);

    const token = nextToken++;
    tokens.set(folderId, token);
    setFolderState(folderId, { status: "loading" });

    try {
      const nodes = await fetchChildren(folderId, controller.signal);
      if (!active || controller.signal.aborted || tokens.get(folderId) !== token) return;

      if (currentOnReplace) currentOnReplace(folderId, nodes);
      else currentOnNodes(nodes);
      setFolderState(folderId, { status: "ready" });
    } catch (error) {
      if (!active || controller.signal.aborted || tokens.get(folderId) !== token) return;

      // 404 on a folder that disappeared or became hidden is treated as empty without confirming existence.
      if (error instanceof ApiError && error.status === 404) {
        currentOnReplace?.(folderId, []);
        setFolderState(folderId, { status: "ready" });
        return;
      }

      setFolderState(folderId, { status: "error", message: "Couldn't load folder." });
    } finally {
      if (controllers.get(folderId) === controller) {
        controllers.delete(folderId);
      }
    }
  }

  return {
    getState: (folderId) => states[folderId] ?? IDLE_STATE,
    load,
    setOnNodes: (nextOnNodes) => {
      currentOnNodes = nextOnNodes;
    },
    setOnReplaceChildren: (nextOnReplace) => {
      currentOnReplace = nextOnReplace;
    },
    reset,
  };
}

export type UseVisitorExplorerOptions = {
  enabled: boolean;
  vaultId: string | undefined;
  addNodes: (nodes: readonly VaultNode[]) => void;
  replaceChildren?: (parentId: string, nodes: readonly VaultNode[]) => void;
  /** Incremented when the root vault reloads (e.g. after secret unlock) to clear cached folder states. */
  resetKey?: string | number;
};

export function useVisitorExplorer({
  enabled,
  vaultId,
  addNodes,
  replaceChildren,
  resetKey = 0,
}: UseVisitorExplorerOptions) {
  const [states, setStates] = useState<Record<string, FolderLoadState>>({});

  const [loader] = useState<VisitorFolderLoader>(() =>
    createVisitorFolderLoader({
      onStatesChange: setStates,
    }),
  );

  useEffect(() => {
    loader.setOnNodes(addNodes);
    loader.setOnReplaceChildren(replaceChildren);
  }, [loader, addNodes, replaceChildren]);

  useEffect(() => {
    loader.reset();
    return () => loader.reset();
  }, [loader, enabled, vaultId, resetKey]);

  const loadFolder = useCallback(
    (folderId: string, options?: { depth?: number; force?: boolean }) => {
      if (!enabled || !vaultId) return Promise.resolve();
      return loader.load(folderId, options);
    },
    [loader, enabled, vaultId],
  );

  const getFolderState = useCallback((folderId: string): FolderLoadState => states[folderId] ?? IDLE_STATE, [states]);

  const retryFolder = useCallback(
    (folderId: string, depth?: number) => loadFolder(folderId, { depth, force: true }),
    [loadFolder],
  );

  const reloadFolder = useCallback(
    (folderId: string, depth?: number) => loadFolder(folderId, { depth, force: true }),
    [loadFolder],
  );

  return {
    getFolderState,
    loadFolder,
    retryFolder,
    reloadFolder,
  };
}
