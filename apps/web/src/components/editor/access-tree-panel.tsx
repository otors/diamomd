import type { AccessMode, AccessSource, AccessTreeNode, NodeAccessTreeResponse } from "@diamomd/shared/vaults";
import {
  ChevronRight,
  Eye,
  FileText,
  Folder as FolderIcon,
  FolderOpen,
  Gem,
  Loader2,
  Lock,
  Pencil,
  TriangleAlert,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { buildTree, type VaultTreeNode } from "@/lib/build-tree";
import { getNodeAccessTree } from "@/lib/nodes-api";
import { ApiError } from "@/lib/notes-api";
import { cn } from "@/lib/utils";

export type AccessTreeLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "refresh_error"; message: string }
  | { status: "ready"; data: NodeAccessTreeResponse };

const MODE_LABELS: Record<AccessMode, string> = {
  public_read: "Read-only",
  public_write: "Read-write",
  private: "Private",
};

const FULL_MODE_LABELS: Record<AccessMode, string> = {
  public_read: "Public read-only",
  public_write: "Public read-write",
  private: "Private",
};

const SOURCE_LABELS: Record<AccessSource, string> = {
  own: "Own",
  inherited: "Inherited",
  default: "Default",
};

function ModeIcon({ mode }: { mode: AccessMode }) {
  if (mode === "private") return <Lock className="size-3 shrink-0" aria-hidden />;
  if (mode === "public_write") return <Pencil className="size-3 shrink-0" aria-hidden />;
  return <Eye className="size-3 shrink-0" aria-hidden />;
}

export function deriveTreeContext(
  tree: NodeAccessTreeResponse | null,
  nodeId: string,
): {
  breadcrumbParts: string[];
  nodeName: string;
  governingPath: string | null;
  ancestorFolderIds: string[];
} {
  if (!tree) {
    return { breadcrumbParts: [], nodeName: "Access settings", governingPath: null, ancestorFolderIds: [] };
  }

  const byId = new Map(tree.nodes.map((node) => [node.id, node]));
  const selected = byId.get(nodeId);
  if (!selected) {
    return { breadcrumbParts: [], nodeName: "Access settings", governingPath: null, ancestorFolderIds: [] };
  }

  const chain: AccessTreeNode[] = [];
  const visited = new Set<string>();
  let cursor: AccessTreeNode | undefined = selected;
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }

  const breadcrumbParts = chain.map((node) => node.displayName);
  const ancestorFolderIds = chain
    .slice(0, -1)
    .filter((node) => node.isFolder)
    .map((node) => node.id);

  return {
    breadcrumbParts,
    nodeName: selected.displayName,
    governingPath: breadcrumbParts.length > 0 ? `/${breadcrumbParts.join("/")}` : null,
    ancestorFolderIds,
  };
}

function describeTreeError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status < 500 && error.message) return error.message;
  return fallback;
}

export function shouldFetchAccessTree({ nodeId, isOwner }: { nodeId: string | null; isOwner: boolean }): boolean {
  return isOwner && nodeId !== null;
}

export function useNodeAccessTree({ nodeId, isOwner }: { nodeId: string | null; isOwner: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<AccessTreeLoadState>({ status: "idle" });

  const shouldFetch = shouldFetchAccessTree({ nodeId, isOwner });
  const activeNodeIdRef = useRef<string | null>(nodeId);
  const latestSeqRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const readyTreeRef = useRef<NodeAccessTreeResponse | null>(null);

  useEffect(() => {
    activeNodeIdRef.current = nodeId;
  }, [nodeId]);

  useEffect(() => {
    if (!shouldFetch || !nodeId) {
      controllerRef.current?.abort();
      controllerRef.current = null;
      readyTreeRef.current = null;
      latestSeqRef.current += 1;
      return;
    }

    const currentReady = readyTreeRef.current;
    if (attempt === 0 && currentReady && currentReady.nodes.some((node) => node.id === nodeId)) {
      return;
    }

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const seq = ++latestSeqRef.current;
    readyTreeRef.current = null;

    getNodeAccessTree(nodeId, controller.signal)
      .then((data) => {
        if (controller.signal.aborted || seq !== latestSeqRef.current) return;
        readyTreeRef.current = data;
        setState({ status: "ready", data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || seq !== latestSeqRef.current) return;
        readyTreeRef.current = null;
        setState({
          status: "error",
          message: describeTreeError(error, "Couldn't load the Treasure tree."),
        });
      });

    return () => {
      controller.abort();
      latestSeqRef.current += 1;
    };
  }, [shouldFetch, nodeId, attempt]);

  const retry = useCallback(() => {
    readyTreeRef.current = null;
    setState({ status: "loading" });
    setAttempt((current) => current + 1);
  }, []);

  const refreshTree = useCallback(
    async (fallbackNodeId?: string): Promise<boolean> => {
      const targetId = activeNodeIdRef.current ?? fallbackNodeId;
      if (!isOwner || !targetId) return false;

      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const seq = ++latestSeqRef.current;

      try {
        const data = await getNodeAccessTree(targetId, controller.signal);
        if (controller.signal.aborted || seq !== latestSeqRef.current) return false;
        readyTreeRef.current = data;
        setState({ status: "ready", data });
        return true;
      } catch (error) {
        if (controller.signal.aborted || seq !== latestSeqRef.current) return false;
        readyTreeRef.current = null;
        setState({
          status: "refresh_error",
          message: describeTreeError(error, "Couldn't reload the Treasure tree after saving."),
        });
        return false;
      }
    },
    [isOwner],
  );

  if (!shouldFetch || !nodeId) {
    return { state: { status: "idle" } as const, retry, refreshTree };
  }

  // Never show nodes from another Treasure while loading a different or missing nodeId.
  const effectiveState: AccessTreeLoadState =
    state.status === "ready" && !state.data.nodes.some((node) => node.id === nodeId)
      ? { status: "loading" }
      : state.status === "idle"
        ? { status: "loading" }
        : state;

  return { state: effectiveState, retry, refreshTree };
}

function TreeItemRow({
  node,
  meta,
  selected,
  isRoot,
  isOpen,
  onSelect,
}: {
  node: { id: string; displayName: string; isFolder: boolean };
  meta: AccessTreeNode | undefined;
  selected: boolean;
  isRoot?: boolean;
  isOpen?: boolean;
  onSelect: (nodeId: string) => void;
}) {
  const fullLabel = meta
    ? `${node.displayName} — ${FULL_MODE_LABELS[meta.effectiveMode]} (${SOURCE_LABELS[meta.source]})`
    : node.displayName;

  return (
    <button
      type="button"
      title={fullLabel}
      aria-label={fullLabel}
      aria-current={selected ? "page" : undefined}
      onClick={() => onSelect(node.id)}
      className={cn(
        "flex h-8 min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring",
        selected ? "bg-sidebar-primary/12 font-medium text-sidebar-primary" : "text-foreground hover:bg-muted/60",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {isRoot ? (
          <Gem className="size-3.5 shrink-0 text-sidebar-primary" aria-hidden />
        ) : node.isFolder ? (
          isOpen ? (
            <FolderOpen className="size-3.5 shrink-0 text-sidebar-primary" aria-hidden />
          ) : (
            <FolderIcon className="size-3.5 shrink-0 text-sidebar-primary" aria-hidden />
          )
        ) : (
          <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <span className="truncate">{node.displayName}</span>
      </span>
      {meta && (
        <span className="flex shrink-0 items-center gap-1 text-[11px]">
          <span
            className={cn(
              "inline-flex items-center gap-1",
              meta.effectiveMode === "private" ? "text-foreground/80" : "text-muted-foreground",
            )}
          >
            <ModeIcon mode={meta.effectiveMode} />
            <span>{MODE_LABELS[meta.effectiveMode]}</span>
          </span>
          {meta.source === "own" ? (
            <span className="rounded bg-sidebar-primary/15 px-1 py-px text-[10px] font-medium text-sidebar-primary">
              Own
            </span>
          ) : (
            <span className="text-[10px] text-muted-foreground/80">{SOURCE_LABELS[meta.source]}</span>
          )}
        </span>
      )}
    </button>
  );
}

function AccessTreeBranch({
  node,
  metaById,
  selectedNodeId,
  openFolders,
  onToggleFolder,
  onSelectNode,
}: {
  node: VaultTreeNode;
  metaById: Map<string, AccessTreeNode>;
  selectedNodeId: string;
  openFolders: readonly string[];
  onToggleFolder: (folderId: string, open: boolean) => void;
  onSelectNode: (nodeId: string) => void;
}) {
  const meta = metaById.get(node.id);
  const selected = node.id === selectedNodeId;

  if (!node.isFolder) {
    return (
      <div className="flex min-w-0 items-center gap-0.5">
        <span aria-hidden className="size-5 shrink-0" />
        <TreeItemRow node={node} meta={meta} selected={selected} onSelect={onSelectNode} />
      </div>
    );
  }

  const isOpen = openFolders.includes(node.id);
  return (
    <Collapsible open={isOpen} onOpenChange={(open) => onToggleFolder(node.id, open)}>
      <div className="flex min-w-0 items-center gap-0.5">
        <CollapsibleTrigger
          render={
            <button
              type="button"
              aria-label={`${isOpen ? "Collapse" : "Expand"} ${node.displayName}`}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            />
          }
        >
          <ChevronRight className={cn("size-3.5 transition-transform", isOpen && "rotate-90")} aria-hidden />
        </CollapsibleTrigger>
        <TreeItemRow node={node} meta={meta} selected={selected} isOpen={isOpen} onSelect={onSelectNode} />
      </div>
      <CollapsibleContent className="ml-2.5 flex flex-col gap-0.5 border-l border-border/70 pl-2">
        {node.children.map((child) => (
          <AccessTreeBranch
            key={child.id}
            node={child}
            metaById={metaById}
            selectedNodeId={selectedNodeId}
            openFolders={openFolders}
            onToggleFolder={onToggleFolder}
            onSelectNode={onSelectNode}
          />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function AccessTreePanel({
  treeState,
  selectedNodeId,
  openFolders,
  onToggleFolder,
  onSelectNode,
  onRetry,
}: {
  treeState: AccessTreeLoadState;
  selectedNodeId: string;
  openFolders: readonly string[];
  onToggleFolder: (folderId: string, open: boolean) => void;
  onSelectNode: (nodeId: string) => void;
  onRetry: () => void;
}) {
  const metaById = treeState.status === "ready" ? new Map(treeState.data.nodes.map((n) => [n.id, n])) : null;
  const rootMeta = treeState.status === "ready" ? metaById?.get(treeState.data.rootNodeId) : undefined;
  const childrenTree = treeState.status === "ready" ? buildTree(treeState.data.nodes, treeState.data.rootNodeId) : [];

  return (
    <aside
      aria-label="Treasure tree"
      className="flex h-full min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <div>
        <h2 className="text-sm font-semibold">Treasure nodes</h2>
        <p className="text-xs text-muted-foreground">Select a node to edit its rules</p>
      </div>

      {treeState.status === "loading" && (
        <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          Loading tree…
        </div>
      )}

      {(treeState.status === "error" || treeState.status === "refresh_error") && (
        <Alert variant="destructive">
          <TriangleAlert className="size-4" aria-hidden />
          <AlertTitle>
            {treeState.status === "refresh_error" ? "Couldn't reload tree" : "Couldn't load tree"}
          </AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>{treeState.message}</span>
            <div>
              <Button type="button" size="xs" variant="outline" onClick={onRetry}>
                Retry loading
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {treeState.status === "ready" && metaById && rootMeta && (
        <nav
          aria-label="Treasure nodes"
          className="flex max-h-64 flex-col gap-1 overflow-x-hidden overflow-y-auto pr-1 lg:max-h-[calc(100vh-15rem)]"
        >
          <TreeItemRow
            node={rootMeta}
            meta={rootMeta}
            selected={rootMeta.id === selectedNodeId}
            isRoot
            onSelect={onSelectNode}
          />
          <div className="ml-2 flex flex-col gap-0.5 border-l border-border pl-2">
            {childrenTree.map((node) => (
              <AccessTreeBranch
                key={node.id}
                node={node}
                metaById={metaById}
                selectedNodeId={selectedNodeId}
                openFolders={openFolders}
                onToggleFolder={onToggleFolder}
                onSelectNode={onSelectNode}
              />
            ))}
          </div>
        </nav>
      )}
    </aside>
  );
}
