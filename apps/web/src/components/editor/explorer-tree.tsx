import { canonicalize } from "@diamomd/shared/names";
import type { Treasure } from "@diamomd/shared/users";
import { EXPLORER_MAX_DEPTH } from "@diamomd/shared/vaults";
import { ChevronRight, FileText, Folder as FolderIcon, FolderOpen, Gem, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import type { FolderLoadState } from "@/app/hooks/use-visitor-explorer";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { VaultTreeNode } from "@/lib/build-tree";
import { cn } from "@/lib/utils";
import type { ContextTarget } from "@/types/editor";

function canonicalPath(path: string): string {
  return path.split("/").filter(Boolean).map(canonicalize).join("/");
}

export function FileRow({ name, selected, onClick }: { name: string; selected: boolean; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        "h-7 w-full justify-start gap-2 px-2 font-normal text-muted-foreground",
        selected && "bg-muted text-foreground dark:bg-muted",
      )}
      aria-current={selected || undefined}
      onClick={onClick}
    >
      <FileText />
      <span className="truncate">{name}</span>
    </Button>
  );
}

export type ExplorerTreeProps = {
  mode: "owner" | "visitor";
  tree: readonly VaultTreeNode[];
  activeCanonicalPath: string;
  openFolders: readonly string[];
  onToggleFolder: (path: string, open: boolean, nodeId: string, depth: number) => void;
  onOpenFile: (path: string) => void;
  getFolderState?: (folderId: string) => FolderLoadState;
  onRetryFolder?: (folderId: string, depth: number) => void;
  maxDepth?: number;
  ownerTreasures?: {
    currentVaultId?: string;
    treasures: readonly Treasure[];
    onSelectTreasure: (displayName: string) => void;
  };
  editingNodeId?: string;
  renderRenameInput?: () => ReactNode;
  creatingFileFolder?: string;
  inlineFileForm?: ReactNode;
  creatingFolderParent?: string;
  inlineFolderForm?: ReactNode;
  wrapContextMenu?: (target: ContextTarget, children: ReactNode) => ReactNode;
};

type TreeNodeProps = {
  mode: "owner" | "visitor";
  node: VaultTreeNode;
  depth: number;
  maxDepth: number;
  parentPath?: string;
  parentNodeId?: string;
  activeCanonicalPath: string;
  openFolders: readonly string[];
  onToggleFolder: (path: string, open: boolean, nodeId: string, depth: number) => void;
  onOpenFile: (path: string) => void;
  getFolderState?: (folderId: string) => FolderLoadState;
  onRetryFolder?: (folderId: string, depth: number) => void;
  editingNodeId?: string;
  renderRenameInput?: () => ReactNode;
  creatingFileFolder?: string;
  inlineFileForm?: ReactNode;
  creatingFolderParent?: string;
  inlineFolderForm?: ReactNode;
  wrapContextMenu?: (target: ContextTarget, children: ReactNode) => ReactNode;
};

function TreeNode({
  mode,
  node,
  depth,
  maxDepth,
  parentPath,
  parentNodeId,
  activeCanonicalPath,
  openFolders,
  onToggleFolder,
  onOpenFile,
  getFolderState,
  onRetryFolder,
  editingNodeId,
  renderRenameInput,
  creatingFileFolder,
  inlineFileForm,
  creatingFolderParent,
  inlineFolderForm,
  wrapContextMenu,
}: TreeNodeProps) {
  const isEditing = editingNodeId === node.id;
  const wrap = (target: ContextTarget, content: ReactNode) =>
    wrapContextMenu ? wrapContextMenu(target, content) : content;

  if (!node.isFolder) {
    if (isEditing && renderRenameInput) {
      return renderRenameInput();
    }
    const selected = canonicalPath(node.path) === activeCanonicalPath;
    return wrap(
      {
        kind: "file",
        name: node.displayName,
        folderName: parentPath,
        nodeId: node.id,
        parentNodeId,
        nodePath: node.path,
      },
      <FileRow name={`${node.displayName}.md`} selected={selected} onClick={() => onOpenFile(node.path)} />,
    );
  }

  const atDepthLimit = depth >= maxDepth;
  const isOpen = !atDepthLimit && openFolders.includes(node.path);
  const folderState = mode === "visitor" && getFolderState ? getFolderState(node.id) : { status: "ready" as const };
  const isCreatingInside = creatingFileFolder === node.path || creatingFolderParent === node.path;

  const folderTriggerContent = atDepthLimit ? (
    <div className="flex h-7 w-full items-center gap-1.5 px-2 text-sm text-muted-foreground" data-depth-limit="true">
      <FolderIcon className="size-4 shrink-0 text-primary/70" />
      <span className="truncate">{node.displayName}</span>
    </div>
  ) : (
    <CollapsibleTrigger
      render={
        <Button variant="ghost" size="sm" className="group/folder h-7 w-full justify-start gap-1.5 px-2 font-normal" />
      }
    >
      <ChevronRight className="text-muted-foreground transition-transform group-data-panel-open/folder:rotate-90" />
      {isOpen ? <FolderOpen className="text-primary" /> : <FolderIcon className="text-primary" />}
      <span className="truncate">{node.displayName}</span>
    </CollapsibleTrigger>
  );

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={(open) => !atDepthLimit && onToggleFolder(node.path, open, node.id, depth)}
    >
      {isEditing && renderRenameInput
        ? renderRenameInput()
        : wrap(
            {
              kind: "folder",
              name: node.displayName,
              folderName: node.path,
              nodeId: node.id,
              parentNodeId,
              nodePath: node.path,
            },
            folderTriggerContent,
          )}
      {!atDepthLimit && (
        <CollapsibleContent className="ml-3.5 flex flex-col gap-px border-l border-border pl-2">
          {node.children.map((child) => (
            <TreeNode
              key={child.id}
              mode={mode}
              node={child}
              depth={depth + 1}
              maxDepth={maxDepth}
              parentPath={node.path}
              parentNodeId={node.id}
              activeCanonicalPath={activeCanonicalPath}
              openFolders={openFolders}
              onToggleFolder={onToggleFolder}
              onOpenFile={onOpenFile}
              getFolderState={getFolderState}
              onRetryFolder={onRetryFolder}
              editingNodeId={editingNodeId}
              renderRenameInput={renderRenameInput}
              creatingFileFolder={creatingFileFolder}
              inlineFileForm={inlineFileForm}
              creatingFolderParent={creatingFolderParent}
              inlineFolderForm={inlineFolderForm}
              wrapContextMenu={wrapContextMenu}
            />
          ))}
          {mode === "visitor" && folderState.status === "loading" && (
            <div className="flex h-7 items-center gap-2 px-2 text-xs text-muted-foreground" role="status">
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              <span>Loading...</span>
            </div>
          )}
          {mode === "visitor" && folderState.status === "error" && (
            <div className="flex h-7 items-center justify-between gap-2 px-2 text-xs text-destructive" role="alert">
              <span className="truncate">{folderState.message}</span>
              {onRetryFolder && (
                <button
                  type="button"
                  className="shrink-0 underline hover:no-underline"
                  onClick={() => onRetryFolder(node.id, depth)}
                >
                  Retry
                </button>
              )}
            </div>
          )}
          {mode === "visitor" && folderState.status === "ready" && node.children.length === 0 && !isCreatingInside && (
            <p className="flex h-7 items-center px-2 text-xs text-muted-foreground">Empty</p>
          )}
          {creatingFileFolder === node.path && inlineFileForm}
          {creatingFolderParent === node.path && inlineFolderForm}
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}

export function ExplorerTree({
  mode,
  tree,
  activeCanonicalPath,
  openFolders,
  onToggleFolder,
  onOpenFile,
  getFolderState,
  onRetryFolder,
  maxDepth = EXPLORER_MAX_DEPTH,
  ownerTreasures,
  editingNodeId,
  renderRenameInput,
  creatingFileFolder,
  inlineFileForm,
  creatingFolderParent,
  inlineFolderForm,
  wrapContextMenu,
}: ExplorerTreeProps) {
  const renderNodes = () => (
    <>
      {tree.map((node) => (
        <TreeNode
          key={node.id}
          mode={mode}
          node={node}
          depth={0}
          maxDepth={maxDepth}
          activeCanonicalPath={activeCanonicalPath}
          openFolders={openFolders}
          onToggleFolder={onToggleFolder}
          onOpenFile={onOpenFile}
          getFolderState={getFolderState}
          onRetryFolder={onRetryFolder}
          editingNodeId={editingNodeId}
          renderRenameInput={renderRenameInput}
          creatingFileFolder={creatingFileFolder}
          inlineFileForm={inlineFileForm}
          creatingFolderParent={creatingFolderParent}
          inlineFolderForm={inlineFolderForm}
          wrapContextMenu={wrapContextMenu}
        />
      ))}
    </>
  );

  if (mode === "owner" && ownerTreasures && ownerTreasures.treasures.length > 0) {
    return (
      <div className="flex flex-col gap-1">
        {ownerTreasures.treasures.map((treasure) => {
          const isCurrent = treasure.id === ownerTreasures.currentVaultId;
          if (!isCurrent) {
            return (
              <Button
                key={treasure.id}
                variant="ghost"
                size="sm"
                className="h-7 w-full justify-start gap-2 px-2 font-normal text-muted-foreground"
                onClick={() => ownerTreasures.onSelectTreasure(treasure.displayName)}
              >
                <Gem className="size-4 shrink-0 text-primary/80" aria-hidden />
                <span className="truncate">{treasure.displayName}</span>
              </Button>
            );
          }

          return (
            <div key={treasure.id} className="flex flex-col gap-px">
              <div className="flex h-7 items-center gap-2 rounded-md bg-muted/50 px-2 text-sm font-medium text-foreground">
                <Gem className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{treasure.displayName}</span>
              </div>
              <div className="ml-3.5 flex flex-col gap-px border-l border-border pl-2">{renderNodes()}</div>
            </div>
          );
        })}
      </div>
    );
  }

  return <div className="flex flex-col gap-px">{renderNodes()}</div>;
}
