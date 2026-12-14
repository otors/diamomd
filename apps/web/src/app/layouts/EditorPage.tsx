import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FocusEvent, FormEvent, ReactNode } from "react";
import { getEntryContextMenuFlags, type ContextTarget } from "../../types/editor";
import { FileText, Files, Loader2, Search, Settings, Shield, ShieldOff, TriangleAlert } from "lucide-react";
import { canonicalize, validateName } from "@diamomd/shared/names";
import { EXPLORER_MAX_DEPTH } from "@diamomd/shared/vaults";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useExplorerLive } from "@/app/hooks/use-explorer-live";
import { useExternalEmbedsPreference } from "@/app/hooks/use-external-embeds-preference";
import { useVisitorExplorer } from "@/app/hooks/use-visitor-explorer";
import { useYjsRoom } from "@/app/hooks/use-yjs-room";
import type { NodeSource } from "@/app/node-source";
import { buildTree, collectTreeFiles, type VaultTreeNode } from "@/lib/build-tree";
import { listNodeChildren } from "@/lib/nodes-api";
import { ApiError } from "@/lib/notes-api";
import { listVaultNodes } from "@/lib/vaults-api";
import { DiamomdLockup } from "@/components/icons/diamomd-lockup";
import { useTheme } from "@/components/theme-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ExplorerTree } from "@/components/editor/explorer-tree";
import { MarkdownPreview } from "@/components/editor/markdown-preview";
import { EditorTabList } from "@/components/editor/editor-tabs";
import { MarkdownEditor } from "@/components/editor/markdown-editor";
import { OnlineAvatarList } from "@/components/editor/online-avatar-list";
import { SyncStatusBanner } from "@/components/editor/sync-status-banner";
import { ViewModeSwitch } from "@/components/editor/view-mode-switch";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

function RailButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn(active && "bg-muted dark:bg-muted")}
            onClick={onClick}
            aria-label={label}
            aria-pressed={active}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

type EntryActions = {
  canEdit: boolean;
  isOwner: boolean;
  openInTab: (target: ContextTarget) => void;
  newFile: (folderName?: string, parentId?: string) => void;
  newFolder: (folderName?: string, parentId?: string) => void;
  rename: (target: ContextTarget) => void;
  remove: (target: ContextTarget) => void;
  accessSettings: (target: ContextTarget) => void;
};

function EntryContextMenu({
  target,
  actions,
  rootNodeId,
  className,
  children,
}: {
  target: ContextTarget;
  actions: EntryActions;
  rootNodeId?: string;
  className?: string;
  children: ReactNode;
}) {
  const parentFolder = target.kind === "folder" ? (target.folderName ?? target.name) : target.folderName;
  const parentId = target.kind === "folder" ? target.nodeId : target.kind === "root" ? rootNodeId : target.parentNodeId;
  const flags = getEntryContextMenuFlags(actions, target.kind);

  if (!flags.showCreate && !flags.showAccessSettings && !flags.showOpenInTab) {
    return <div className={className}>{children}</div>;
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger className={className}>{children}</ContextMenuTrigger>
      {/* finalFocus={false}: não devolve o foco ao item, senão o input de renomear/criar perde o foco e é cancelado */}
      <ContextMenuContent className="w-48" finalFocus={false}>
        {flags.showOpenInTab && (
          <ContextMenuItem onClick={() => actions.openInTab(target)}>Open in tab</ContextMenuItem>
        )}
        {flags.showCreate && (
          <>
            <ContextMenuItem onClick={() => actions.newFile(parentFolder, parentId)}>New file</ContextMenuItem>
            <ContextMenuItem onClick={() => actions.newFolder(parentFolder, parentId)}>New folder</ContextMenuItem>
          </>
        )}
        {flags.showAccessSettings && (
          <>
            {(flags.showCreate || flags.showOpenInTab) && <ContextMenuSeparator />}
            <ContextMenuItem onClick={() => actions.accessSettings(target)}>Sharing &amp; access</ContextMenuItem>
          </>
        )}
        {flags.showModify && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onClick={() => actions.rename(target)}>Rename</ContextMenuItem>
            <ContextMenuItem variant="destructive" onClick={() => actions.remove(target)}>
              Delete
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

function NoteLoading() {
  const [showIndicator, setShowIndicator] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShowIndicator(true), 150);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div
      className="mx-auto flex min-h-0 w-[min(760px,calc(100%-64px))] flex-1 items-center justify-center gap-2 border-x border-border text-sm text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      {showIndicator && (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Loading note…
        </>
      )}
    </div>
  );
}

function NoteLoadError({
  message,
  onRetry,
  fallbackSubPath,
  onFallback,
}: {
  message: string;
  onRetry: () => void;
  fallbackSubPath?: string;
  onFallback: (subPath: string) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center" role="alert">
      <TriangleAlert className="size-5 text-destructive" aria-hidden />
      <div className="space-y-1">
        <p className="text-sm font-medium">Couldn't load this note</p>
        <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      </div>
      {fallbackSubPath ? (
        <Button variant="outline" size="sm" onClick={() => onFallback(fallbackSubPath)}>
          Back to {fallbackSubPath}
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

function stripMdExtension(path: string): string {
  return path.replace(/\.md$/i, "");
}

function toTabKey(subPath: string): string {
  const clean = stripMdExtension(subPath);
  return clean ? `${clean}.md` : "";
}

function ancestorPaths(subPath: string): string[] {
  const segments = stripMdExtension(subPath).split("/").filter(Boolean);
  const paths: string[] = [];
  for (let i = 1; i < segments.length; i++) {
    paths.push(segments.slice(0, i).join("/"));
  }
  return paths;
}

function canonicalPath(subPath: string): string {
  return stripMdExtension(subPath)
    .split("/")
    .filter(Boolean)
    .map((segment) => canonicalize(segment))
    .join("/");
}

function EditorPage({
  username,
  notePath,
  activeFilePath,
  onNavigateNote,
  onUnlockEditing,
  onSyncAccessLost,
  source,
}: {
  username?: string;
  notePath: string;
  activeFilePath?: string;
  onNavigateNote: (subPath: string, options?: { replace?: boolean }) => void | Promise<void>;
  onUnlockEditing?: () => void;
  onSyncAccessLost?: () => void;
  source: NodeSource;
}) {
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const { vault, note } = source;
  const canEdit = source.canEditNote ?? vault.canEdit;
  const isOwner = Boolean(source.isOwner);
  const readyNote = note.load.status === "ready" ? note.load.note : undefined;
  const syncNoteId = readyNote?.id ?? null;
  const yjsRoom = useYjsRoom(syncNoteId, source.requestSyncTicket, { readOnly: !canEdit });

  const [readOnlyNoteId, setReadOnlyNoteId] = useState<string | null>(null);
  if (!canEdit && readyNote?.id && readOnlyNoteId !== readyNote.id) {
    setReadOnlyNoteId(readyNote.id);
  } else if (canEdit && yjsRoom.initialized && readOnlyNoteId !== null) {
    setReadOnlyNoteId(null);
  }
  const keepPreviewDuringSyncUnlock = canEdit && !yjsRoom.initialized && readyNote?.id === readOnlyNoteId;
  const showReadOnlyInitialPreview = !canEdit && !yjsRoom.initialized;

  const handledSyncLossRef = useRef<string | null>(null);
  useEffect(() => {
    if (!yjsRoom.permanentError || !onSyncAccessLost || !syncNoteId) {
      if (!yjsRoom.permanentError) handledSyncLossRef.current = null;
      return;
    }
    if (handledSyncLossRef.current === syncNoteId) return;
    handledSyncLossRef.current = syncNoteId;
    onSyncAccessLost();
  }, [yjsRoom.permanentError, onSyncAccessLost, syncNoteId]);
  const initialTabKey = activeFilePath ? toTabKey(activeFilePath) : "";
  const [liveText, setLiveText] = useState<{ noteId: string; text: string } | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>(() => (initialTabKey ? [initialTabKey] : []));
  const [activeTab, setActiveTab] = useState(() => initialTabKey);
  const [syncedFilePath, setSyncedFilePath] = useState(activeFilePath);
  const [previewing, setPreviewing] = useState(false);
  const { embedsEnabled, setEmbedsEnabled, toggleEmbedsEnabled } = useExternalEmbedsPreference();
  const [activePanel, setActivePanel] = useState<"explorer" | "search">("explorer");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsCategory, setSettingsCategory] = useState<"appearance" | "editor" | "access" | "about">("appearance");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFile, setSelectedFile] = useState(() => initialTabKey);
  const [openFolders, setOpenFolders] = useState<string[]>(() => ancestorPaths(activeFilePath ?? ""));
  const [newFileName, setNewFileName] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFileFolder, setCreatingFileFolder] = useState<string | undefined>();
  const [creatingFileParentId, setCreatingFileParentId] = useState<string | undefined>();
  const [creatingFolderParent, setCreatingFolderParent] = useState<string | undefined>();
  const [creatingFolderParentId, setCreatingFolderParentId] = useState<string | undefined>();
  const [sidebarError, setSidebarError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ContextTarget | null>(null);
  const [editingTarget, setEditingTarget] = useState<ContextTarget | null>(null);
  const [editingValue, setEditingValue] = useState("");

  useEffect(() => {
    if (!sidebarError) return;
    const timer = setTimeout(() => setSidebarError(null), 4000);
    return () => clearTimeout(timer);
  }, [sidebarError]);

  if (activeFilePath !== syncedFilePath) {
    setSyncedFilePath(activeFilePath);
    if (activeFilePath) {
      const nextTabKey = toTabKey(activeFilePath);
      if (nextTabKey) {
        setActiveTab(nextTabKey);
        setSelectedFile(nextTabKey);
        setOpenTabs((current) => (current.includes(nextTabKey) ? current : [...current, nextTabKey]));
      }
      const ancestors = ancestorPaths(activeFilePath);
      if (ancestors.length > 0) {
        setOpenFolders((current) => {
          const missing = ancestors.filter((path) => !current.includes(path));
          return missing.length > 0 ? [...current, ...missing] : current;
        });
      }
    }
  }

  const isVisitorMode = Boolean(username) && !isOwner;
  const visitorExplorer = useVisitorExplorer({
    enabled: isVisitorMode && vault.status === "ready",
    vaultId: vault.vault?.id,
    addNodes: vault.addNodes,
    replaceChildren: vault.replaceChildren,
    resetKey: vault.treeVersion,
  });

  const prefix = username ? ["u", username] : ["a"];
  const currentMarkdown = readyNote && liveText?.noteId === readyNote.id ? liveText.text : (readyNote?.text ?? "");
  const standaloneNode = vault.standaloneNode;
  const hasSidebarTree = vault.hasTree !== false || Boolean(standaloneNode);
  const vaultTree = useMemo<VaultTreeNode[]>(() => {
    if (vault.status !== "ready" || !vault.vault) return [];
    if (isVisitorMode && vault.hasTree === false) {
      if (!standaloneNode) return [];
      const basePath = activeFilePath || standaloneNode.displayName;
      return [
        {
          id: standaloneNode.id,
          name: standaloneNode.name,
          displayName: standaloneNode.displayName,
          path: basePath,
          isFolder: standaloneNode.isFolder,
          children: standaloneNode.isFolder ? buildTree(vault.nodes, standaloneNode.id, basePath) : [],
        },
      ];
    }
    return buildTree(vault.nodes, vault.vault.id);
  }, [vault.status, vault.vault, vault.hasTree, vault.nodes, isVisitorMode, standaloneNode, activeFilePath]);

  useEffect(() => {
    if (!isVisitorMode || vault.status !== "ready" || openFolders.length === 0) return;

    function checkOpen(nodes: readonly VaultTreeNode[], depth: number) {
      if (depth >= EXPLORER_MAX_DEPTH) return;
      for (const node of nodes) {
        if (!node.isFolder) continue;
        if (openFolders.includes(node.path) && visitorExplorer.getFolderState(node.id).status === "idle") {
          void visitorExplorer.loadFolder(node.id, { depth });
        }
        if (node.children.length > 0) checkOpen(node.children, depth + 1);
      }
    }

    checkOpen(vaultTree, 0);
  }, [isVisitorMode, vault.status, openFolders, vaultTree, visitorExplorer]);

  const subscribedIds = useMemo(() => {
    if (vault.status !== "ready" || !vault.vault) return [];
    if (isVisitorMode && vault.hasTree === false) {
      if (!standaloneNode?.isFolder) return [];
      const standalonePath = activeFilePath || standaloneNode.displayName;
      return openFolders.includes(standalonePath) ? [standaloneNode.id] : [];
    }

    const ids: string[] = [vault.vault.id];
    function collectOpen(nodes: readonly VaultTreeNode[], depth: number) {
      if (depth >= EXPLORER_MAX_DEPTH) return;
      for (const node of nodes) {
        if (!node.isFolder) continue;
        if (openFolders.includes(node.path)) {
          ids.push(node.id);
          if (node.children.length > 0) collectOpen(node.children, depth + 1);
        }
      }
    }
    collectOpen(vaultTree, 0);
    return ids;
  }, [vault.status, vault.vault, vault.hasTree, isVisitorMode, standaloneNode, activeFilePath, openFolders, vaultTree]);

  const [directFetchControllers] = useState(() => new Map<string, AbortController>());
  useEffect(() => {
    return () => {
      for (const controller of directFetchControllers.values()) controller.abort();
      directFetchControllers.clear();
    };
  }, [directFetchControllers]);

  const refreshDirectChildren = useCallback(
    (nodeId: string) => {
      const vaultId = vault.vault?.id;
      directFetchControllers.get(nodeId)?.abort();
      const controller = new AbortController();
      directFetchControllers.set(nodeId, controller);

      const fetchChildren = username
        ? listNodeChildren(nodeId, controller.signal).then(({ nodes }) => nodes)
        : vaultId
          ? listVaultNodes(vaultId, controller.signal).then(({ nodes }) =>
              nodes.filter((node) => node.parentId === nodeId),
            )
          : Promise.resolve([]);

      void fetchChildren
        .then((nodes) => {
          if (!controller.signal.aborted) vault.replaceChildren?.(nodeId, nodes);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          if (error instanceof ApiError && error.status === 404) {
            vault.replaceChildren?.(nodeId, []);
          }
        })
        .finally(() => {
          if (directFetchControllers.get(nodeId) === controller) {
            directFetchControllers.delete(nodeId);
          }
        });
    },
    [directFetchControllers, username, vault],
  );

  const handleLiveChildrenChanged = useCallback(
    (nodeId: string) => {
      if (isVisitorMode && nodeId !== vault.vault?.id) {
        if (visitorExplorer.getFolderState(nodeId).status === "ready") {
          void visitorExplorer.reloadFolder(nodeId);
        }
        return;
      }
      refreshDirectChildren(nodeId);
    },
    [isVisitorMode, vault.vault?.id, visitorExplorer, refreshDirectChildren],
  );

  const handleLiveReconnect = useCallback(
    (nodeIds: string[]) => {
      for (const nodeId of nodeIds) {
        handleLiveChildrenChanged(nodeId);
      }
    },
    [handleLiveChildrenChanged],
  );

  const explorerLive = useExplorerLive({
    enabled: vault.status === "ready" && hasSidebarTree,
    connectionKey: `${username ?? "anon"}:${vault.vault?.id ?? ""}:${vault.treeVersion ?? 0}`,
    subscribedIds,
    onChildrenChanged: handleLiveChildrenChanged,
    onReconnect: handleLiveReconnect,
  });

  const showError = (error: unknown, fallback: string) =>
    setSidebarError(error instanceof Error ? error.message : fallback);

  function openVaultFile(subPath: string, addToTabs = false) {
    const tabName = toTabKey(subPath);
    if (!tabName) return;
    setSelectedFile(tabName);
    setActiveTab(tabName);
    setOpenTabs((current) => {
      if (current.includes(tabName)) return current;
      if (addToTabs) return [...current, tabName];
      if (current.length === 0) return [tabName];
      return current.map((tab) => (tab === activeTab ? tabName : tab));
    });
    const ancestors = ancestorPaths(subPath);
    if (ancestors.length > 0) {
      setOpenFolders((current) => {
        const missing = ancestors.filter((path) => !current.includes(path));
        return missing.length > 0 ? [...current, ...missing] : current;
      });
    }
    setActivePanel("explorer");
    onNavigateNote(stripMdExtension(subPath));
  }

  // Botão "+" das abas: cria "Untitled" (ou "Untitled 1", ...) na raiz e já abre numa aba nova.
  async function createUntitledFile() {
    const targetParentId =
      vault.hasTree !== false ? vault.vault?.id : standaloneNode?.isFolder ? standaloneNode.id : undefined;
    const existingChildren = targetParentId
      ? vault.nodes.filter((node) => node.parentId === targetParentId).map((node) => node.name)
      : [];
    const rootNames = new Set(existingChildren);
    let candidate = "Untitled";
    for (let n = 1; rootNames.has(canonicalize(candidate)); n++) candidate = `Untitled ${n}`;
    const parentPath = vault.hasTree !== false ? undefined : activeFilePath || standaloneNode?.displayName;
    try {
      if (targetParentId) explorerLive.markLocalMutation(targetParentId);
      openVaultFile(await source.createNote(parentPath, candidate, targetParentId), true);
      if (isVisitorMode && targetParentId) void visitorExplorer.reloadFolder(targetParentId);
    } catch (error) {
      showError(error, "Couldn't create note.");
    }
  }

  function closeTab(tabName: string) {
    if (openTabs.length <= 1) return;
    const remaining = openTabs.filter((tab) => tab !== tabName);
    setOpenTabs(remaining);
    if (activeTab === tabName) {
      const nextTab = remaining[remaining.length - 1];
      if (nextTab) selectTab(nextTab);
      else {
        setActiveTab("");
        setSelectedFile("");
      }
    }
  }

  function selectTab(tabName: string) {
    setActiveTab(tabName);
    setSelectedFile(tabName);
    onNavigateNote(stripMdExtension(tabName));
  }

  function createFileIn(folderName?: string, parentId?: string) {
    setCreatingFileFolder(folderName);
    setCreatingFileParentId(parentId);
    if (folderName) setOpenFolders((current) => (current.includes(folderName) ? current : [...current, folderName]));
    setNewFileName(" ");
  }

  function createFolderFromMenu(folderName?: string, parentId?: string) {
    setCreatingFolderParent(folderName);
    setCreatingFolderParentId(parentId);
    if (folderName) setOpenFolders((current) => (current.includes(folderName) ? current : [...current, folderName]));
    setNewFolderName(" ");
  }

  function renameTarget(target: ContextTarget) {
    setEditingTarget(target);
    setEditingValue(target.name);
  }

  async function commitRename() {
    const target = editingTarget;
    const typedRaw = editingValue.trim();
    if (!target || !typedRaw) return setEditingTarget(null);

    setEditingTarget(null);
    const typedName = stripMdExtension(typedRaw);
    if (!typedName || typedName === target.name || !target.nodeId || !target.nodePath) return;

    const parsed = validateName(typedName);
    if (!parsed.ok) {
      setSidebarError(parsed.error.message);
      return;
    }

    try {
      const parentId = vault.nodes.find((node) => node.id === target.nodeId)?.parentId;
      if (parentId) explorerLive.markLocalMutation(parentId);
      const { displayName, commit } = await source.rename(target.nodeId, typedName);

      const oldPath = target.nodePath;
      const slashIndex = oldPath.lastIndexOf("/");
      const newPath = slashIndex === -1 ? displayName : `${oldPath.slice(0, slashIndex)}/${displayName}`;
      const oldTab = toTabKey(oldPath);
      const newTab = toTabKey(newPath);

      const remapTab = (key: string) => {
        if (target.kind === "folder") {
          return key.startsWith(`${oldPath}/`) ? `${newPath}/${key.slice(oldPath.length + 1)}` : key;
        }
        return key === oldTab ? newTab : key;
      };

      const remapFolder = (path: string) =>
        path === oldPath
          ? newPath
          : path.startsWith(`${oldPath}/`)
            ? `${newPath}/${path.slice(oldPath.length + 1)}`
            : path;

      setOpenTabs((current) => current.map(remapTab));
      if (target.kind === "folder") {
        setOpenFolders((current) => current.map(remapFolder));
      }

      const nextActive = remapTab(activeTab);
      if (nextActive !== activeTab) {
        setActiveTab(nextActive);
        setSelectedFile(nextActive);
        // The tree keeps the old name until the URL has moved: a source that creates missing paths would
        // otherwise re-create the old one in between.
        await onNavigateNote(stripMdExtension(nextActive), { replace: true });
      } else if (selectedFile === oldTab) {
        setSelectedFile(newTab);
      }
      commit();
    } catch (error) {
      showError(error, "Couldn't rename this item.");
    }
  }

  function requestDelete(target: ContextTarget) {
    if (target.kind === "root") return;
    setPendingDelete(target);
    setDeleteOpen(true);
  }

  async function confirmDelete() {
    const target = pendingDelete;
    if (!target) return;
    if (!target.nodeId || !target.nodePath) {
      setDeleteOpen(false);
      return;
    }

    const targetId = target.nodeId;
    const targetPath = target.nodePath;

    try {
      const parentId = vault.nodes.find((node) => node.id === targetId)?.parentId;
      if (parentId) explorerLive.markLocalMutation(parentId);
      await source.remove(targetId);
    } catch (error) {
      showError(error, "Couldn't delete this item.");
      setDeleteOpen(false);
      return;
    }

    const targetTab = toTabKey(targetPath);
    const shouldRemoveTab = (key: string) =>
      target.kind === "folder" ? key.startsWith(`${targetPath}/`) : key === targetTab;

    const remaining = openTabs.filter((tab) => !shouldRemoveTab(tab));
    setOpenTabs(remaining);
    if (target.kind === "folder") {
      setOpenFolders((current) => current.filter((path) => path !== targetPath && !path.startsWith(`${targetPath}/`)));
    }

    if (shouldRemoveTab(activeTab)) {
      const nextTab = remaining[remaining.length - 1];
      if (nextTab) {
        selectTab(nextTab);
      } else {
        setActiveTab("");
        setSelectedFile("");
        onNavigateNote("", { replace: true });
      }
    }
    setDeleteOpen(false);
  }

  async function createFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = stripMdExtension(newFileName.trim());
    if (!name) return;
    const folderName = creatingFileFolder;
    const parentId = creatingFileParentId;
    setCreatingFileFolder(undefined);
    setCreatingFileParentId(undefined);
    setNewFileName("");
    setNewFolderName("");
    try {
      const effectiveParentId = parentId ?? vault.vault?.id;
      if (effectiveParentId) explorerLive.markLocalMutation(effectiveParentId);
      openVaultFile(await source.createNote(folderName, name, parentId), true);
      if (isVisitorMode && parentId) void visitorExplorer.reloadFolder(parentId);
    } catch (error) {
      showError(error, "Couldn't create note.");
    }
  }

  async function createFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;

    const parsed = validateName(name);
    if (!parsed.ok) {
      setSidebarError(parsed.error.message);
      return;
    }

    const parentPath = creatingFolderParent;
    const parentId = creatingFolderParentId;
    setNewFolderName("");
    setCreatingFolderParent(undefined);
    setCreatingFolderParentId(undefined);

    try {
      const effectiveParentId = parentId ?? vault.vault?.id;
      if (effectiveParentId) explorerLive.markLocalMutation(effectiveParentId);
      const folderPath = await source.createFolder(parentPath, name, parentId);
      if (isVisitorMode && parentId) void visitorExplorer.reloadFolder(parentId);
      const toOpen = [...ancestorPaths(folderPath), folderPath];
      setOpenFolders((current) => {
        const missing = toOpen.filter((path) => !current.includes(path));
        return missing.length > 0 ? [...current, ...missing] : current;
      });
    } catch (error) {
      showError(error, "Couldn't create folder.");
    }
  }

  function cancelInlineCreate() {
    setNewFileName("");
    setNewFolderName("");
    setCreatingFileFolder(undefined);
    setCreatingFileParentId(undefined);
    setCreatingFolderParent(undefined);
    setCreatingFolderParentId(undefined);
  }

  function cancelOnOutsideFocus(event: FocusEvent<HTMLFormElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) cancelInlineCreate();
  }

  const entryActions: EntryActions = {
    canEdit,
    isOwner,
    openInTab: (target) => {
      const subPath = target.folderName ? `${target.folderName}/${target.name}` : target.name;
      openVaultFile(subPath, true);
    },
    newFile: createFileIn,
    newFolder: createFolderFromMenu,
    rename: renameTarget,
    remove: requestDelete,
    accessSettings: (target) => {
      if (!isOwner || !username) return;
      const nodeId = target.kind === "root" ? vault.vault?.id : target.nodeId;
      if (!nodeId) return;
      void navigate({
        to: "/access/$username/$nodeId",
        params: { username, nodeId },
        search: { from: location.pathname },
      });
    },
  };

  const inlineFileForm = (
    <form className="my-1 flex gap-1.5" onSubmit={createFile} onBlur={cancelOnOutsideFocus}>
      <Input
        autoFocus
        className="h-7 px-2 text-sm"
        value={newFileName.trimStart()}
        onChange={(event) => setNewFileName(event.target.value)}
        placeholder="File name"
        aria-label="New file name"
      />
      <Button type="submit" size="xs" variant="secondary" className="h-7">
        Create
      </Button>
    </form>
  );
  const inlineFolderForm = (
    <form className="my-1 flex gap-1.5" onSubmit={createFolder} onBlur={cancelOnOutsideFocus}>
      <Input
        autoFocus
        className="h-7 px-2 text-sm"
        value={newFolderName.trimStart()}
        onChange={(event) => setNewFolderName(event.target.value)}
        placeholder="Folder name"
        aria-label="New folder name"
      />
      <Button type="submit" size="xs" variant="secondary" className="h-7">
        Create
      </Button>
    </form>
  );

  const query = searchQuery.trim().toLowerCase();
  const vaultSearchResults = query
    ? collectTreeFiles(vaultTree).filter((node) => node.path.toLowerCase().includes(query))
    : [];

  return (
    <main className="min-h-screen min-w-80 overflow-hidden bg-background text-foreground">
      <header className="relative flex h-18 items-center gap-6 border-b border-border bg-background px-6">
        <Link className="inline-flex h-10 shrink-0 items-center text-current" to="/" aria-label="DiamoMD, Home">
          <DiamomdLockup height={32} />
        </Link>
        <div
          className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden text-2xl font-light whitespace-nowrap text-muted-foreground italic"
          aria-label={`Note path ${notePath}`}
        >
          {[...prefix, ...notePath.split("/").filter(Boolean)].map((part, i) => (
            <Fragment key={i}>
              <span>/</span>
              <span>{part}</span>
            </Fragment>
          ))}
        </div>
        <OnlineAvatarList awareness={yjsRoom.room?.provider.awareness ?? null} />
      </header>
      <div className="flex h-[calc(100vh-72px)] min-h-125 items-center p-1">
        {hasSidebarTree && (
          <aside className="relative flex h-full max-h-[982px] w-[355px] rounded-2xl border border-border p-1 max-[900px]:w-[230px]">
            <TooltipProvider>
              <div className="flex w-11 flex-col gap-3 rounded-l-xl border-r border-border bg-background p-1.5">
                <RailButton
                  label="Explorer"
                  active={activePanel === "explorer"}
                  onClick={() => setActivePanel("explorer")}
                >
                  <Files />
                </RailButton>
                <RailButton label="Search" active={activePanel === "search"} onClick={() => setActivePanel("search")}>
                  <Search />
                </RailButton>
                <span className="flex-1" />
                <RailButton label="Settings" active={settingsOpen} onClick={() => setSettingsOpen(true)}>
                  <Settings />
                </RailButton>
              </div>
            </TooltipProvider>
            <EntryContextMenu
              target={{ kind: "root", name: "" }}
              actions={entryActions}
              rootNodeId={vault.vault?.id}
              className="flex w-[300px] min-w-0 flex-col rounded-r-xl bg-background max-[900px]:w-[175px]"
            >
              <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold text-muted-foreground">
                {activePanel === "explorer" ? "Explorer" : "Search"}
              </h2>
              {sidebarError && (
                <div
                  role="alert"
                  className="flex items-center gap-1.5 border-b border-border bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
                >
                  <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{sidebarError}</span>
                </div>
              )}
              <ScrollArea className="min-h-0 flex-1">
                <div className="min-h-full p-3">
                  {activePanel === "explorer" ? (
                    <div className="flex flex-col gap-px">
                      <ExplorerTree
                        mode={isVisitorMode ? "visitor" : "owner"}
                        tree={vaultTree}
                        activeCanonicalPath={canonicalPath(activeFilePath ?? "")}
                        openFolders={openFolders}
                        onToggleFolder={(path, open, nodeId, depth) => {
                          setOpenFolders((current) =>
                            open
                              ? current.includes(path)
                                ? current
                                : [...current, path]
                              : current.filter((item) => item !== path),
                          );
                          if (open && isVisitorMode) {
                            void visitorExplorer.loadFolder(nodeId, { depth });
                          }
                        }}
                        onOpenFile={(path) => openVaultFile(path)}
                        getFolderState={isVisitorMode ? visitorExplorer.getFolderState : undefined}
                        onRetryFolder={isVisitorMode ? visitorExplorer.retryFolder : undefined}
                        editingNodeId={editingTarget?.nodeId}
                        renderRenameInput={() => (
                          <Input
                            autoFocus
                            className="h-7 px-2 text-sm"
                            aria-label="New name"
                            value={editingValue}
                            onChange={(event) => setEditingValue(event.target.value)}
                            onBlur={commitRename}
                            onKeyDown={(event) => event.key === "Enter" && commitRename()}
                          />
                        )}
                        creatingFileFolder={creatingFileFolder}
                        inlineFileForm={inlineFileForm}
                        creatingFolderParent={creatingFolderParent}
                        inlineFolderForm={inlineFolderForm}
                        wrapContextMenu={(target, content) => (
                          <EntryContextMenu target={target} actions={entryActions}>
                            {content}
                          </EntryContextMenu>
                        )}
                      />
                      {!creatingFileFolder && newFileName !== "" && inlineFileForm}
                      {!creatingFolderParent && newFolderName !== "" && inlineFolderForm}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <InputGroup className="h-8">
                        <InputGroupAddon>
                          <Search />
                        </InputGroupAddon>
                        <InputGroupInput
                          value={searchQuery}
                          onChange={(event) => setSearchQuery(event.target.value)}
                          placeholder="Search files"
                          aria-label="Search files"
                        />
                      </InputGroup>
                      {isVisitorMode && (
                        <p className="text-xs text-muted-foreground">
                          Searches only folders you&apos;ve opened so far.
                        </p>
                      )}
                      {query && (
                        <div className="flex flex-col gap-px">
                          {vaultSearchResults.map((node) => (
                            <Button
                              key={node.id}
                              variant="ghost"
                              size="sm"
                              className="h-7 w-full justify-start gap-2 px-2 font-normal text-muted-foreground"
                              onClick={() => openVaultFile(node.path)}
                            >
                              <FileText />
                              <span className="truncate">{node.path.split("/").join(" / ")}.md</span>
                            </Button>
                          ))}
                          {vaultSearchResults.length === 0 && (
                            <span className="px-2 py-1 text-sm text-muted-foreground italic">No files found</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </ScrollArea>
            </EntryContextMenu>
          </aside>
        )}
        <section
          className={`relative flex h-full max-h-[982px] min-w-0 flex-col items-stretch justify-center overflow-hidden p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
            hasSidebarTree ? "w-[calc(100%-355px)] max-[900px]:w-[calc(100%-230px)]" : "w-full"
          }`}
          aria-label="Editor markdown"
        >
          <Tabs
            value={activeTab}
            onValueChange={(value) => selectTab(value as string)}
            className="min-h-0 flex-1 gap-0"
          >
            {openTabs.length > 0 && (
              <EditorTabList
                tabs={openTabs}
                activeTab={activeTab}
                onClose={closeTab}
                onNew={canEdit && vault.hasTree !== false ? () => void createUntitledFile() : undefined}
                canClose={(tab) => openTabs.length > 1 || tab !== activeTab}
              />
            )}
            {activeTab && (
              <TabsContent
                value={activeTab}
                className="@container relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-2xl border border-t-0 border-border bg-card"
              >
                {note.load.status === "loading" || note.load.status === "idle" ? (
                  <NoteLoading />
                ) : note.load.status === "error" ? (
                  <NoteLoadError
                    message={note.load.message}
                    onRetry={note.retry}
                    fallbackSubPath={note.load.fallbackSubPath}
                    onFallback={(subPath) => onNavigateNote(subPath)}
                  />
                ) : (
                  <>
                    {(!canEdit || onUnlockEditing) && (
                      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                        <span className="text-sm text-muted-foreground">
                          {onUnlockEditing ? "Public · Read only" : "Read only"}
                        </span>
                        {onUnlockEditing && (
                          <Button type="button" size="sm" onClick={onUnlockEditing}>
                            Unlock editing
                          </Button>
                        )}
                      </div>
                    )}
                    <SyncStatusBanner
                      initialized={yjsRoom.initialized}
                      status={yjsRoom.status}
                      permanentError={yjsRoom.permanentError}
                      readOnly={!canEdit}
                    />
                    <div className="relative flex min-h-0 flex-1 flex-col">
                      {/* Flutua no canto do painel (fora do fluxo) para a área de escrita ficar colada nas abas.
                        Em painéis estreitos a coluna de texto encosta na borda; aí o switch sai da frente da barra de rolagem. */}
                      {(canEdit || yjsRoom.initialized) && (
                        <div className="absolute top-2.5 right-4 z-10 flex items-center gap-1.5 @max-[920px]:right-[calc((100cqw-min(760px,100cqw-64px))/2+1.25rem)]">
                          {previewing && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-sm"
                                      onClick={toggleEmbedsEnabled}
                                      aria-label={embedsEnabled ? "Hide external embeds" : "Show external embeds"}
                                      aria-pressed={embedsEnabled}
                                    />
                                  }
                                >
                                  {embedsEnabled ? (
                                    <Shield className="size-4" />
                                  ) : (
                                    <ShieldOff className="size-4 text-muted-foreground" />
                                  )}
                                </TooltipTrigger>
                                <TooltipContent side="bottom">
                                  {embedsEnabled
                                    ? "External embeds enabled (click to hide)"
                                    : "External embeds hidden (click to show)"}
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                          <ViewModeSwitch previewing={previewing} onPreviewingChange={setPreviewing} />
                        </div>
                      )}
                      {/* O editor continua montado (só escondido) para manter o desfazer, o cursor e o texto.
                      O `key` recria o editor a cada aba, então cada arquivo tem seu próprio histórico de desfazer. */}
                      <MarkdownEditor
                        key={readyNote ? readyNote.id : activeTab}
                        noteId={readyNote?.id ?? null}
                        yjsRoom={yjsRoom}
                        requestSyncTicket={source.requestSyncTicket}
                        readOnly={!canEdit}
                        onTextChange={readyNote ? (text) => setLiveText({ noteId: readyNote.id, text }) : undefined}
                        className={cn(
                          "mx-auto min-h-0 w-[min(760px,calc(100%-64px))] flex-1 border-x border-border",
                          (previewing || keepPreviewDuringSyncUnlock || showReadOnlyInitialPreview) && "hidden",
                        )}
                      />
                      {/* Mesma rolagem nativa do editor: a barra fica na borda da coluna de escrita, não do painel. */}
                      {(previewing || keepPreviewDuringSyncUnlock || showReadOnlyInitialPreview) && (
                        <div
                          tabIndex={0}
                          aria-label="Viewer"
                          className="mx-auto min-h-0 w-[min(760px,calc(100%-64px))] flex-1 overflow-y-scroll border-x border-border px-18 pt-13 pb-40 outline-none [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
                        >
                          {currentMarkdown.trim() ? (
                            <MarkdownPreview
                              value={currentMarkdown}
                              externalEmbedsEnabled={embedsEnabled}
                              onEnableExternalEmbeds={() => setEmbedsEnabled(true)}
                            />
                          ) : (
                            <p className="text-muted-foreground">Nothing to preview yet.</p>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </TabsContent>
            )}
            {!activeTab && (
              <div className="flex min-h-0 flex-1 items-center justify-center rounded-2xl border border-border bg-card px-6 text-center text-sm text-muted-foreground">
                {vault.status === "error"
                  ? vault.error
                  : canEdit
                    ? "Pick a Gem or create one."
                    : "Pick a Gem to read it."}
              </div>
            )}
          </Tabs>
        </section>
      </div>
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[720px]">
          <DialogHeader className="border-b border-border px-7 py-6">
            <DialogTitle className="text-xl">Settings</DialogTitle>
            <DialogDescription>Customize your DiamoMD workspace.</DialogDescription>
          </DialogHeader>
          <Tabs
            orientation="vertical"
            value={settingsCategory}
            onValueChange={(value) => setSettingsCategory(value as typeof settingsCategory)}
            className="min-h-[330px] gap-0"
          >
            <TabsList className="h-auto w-44 shrink-0 justify-start gap-1 self-stretch rounded-none border-r border-border bg-muted/40 p-3">
              <TabsTrigger value="appearance" className="w-full justify-start px-3 py-2">
                Appearance
              </TabsTrigger>
              <TabsTrigger value="editor" className="w-full justify-start px-3 py-2">
                Editor
              </TabsTrigger>
              {isOwner && username && (
                <TabsTrigger value="access" className="w-full justify-start px-3 py-2">
                  Sharing &amp; access
                </TabsTrigger>
              )}
              <TabsTrigger value="about" className="w-full justify-start px-3 py-2">
                About
              </TabsTrigger>
            </TabsList>
            <TabsContent value="appearance" className="flex flex-col gap-1.5 p-8">
              <h3 className="text-lg font-semibold">Appearance</h3>
              <p className="text-sm text-muted-foreground">Choose how DiamoMD looks while you write.</p>
              <Label className="mt-6">Theme</Label>
              <ButtonGroup className="mt-1 w-fit">
                {(["dark", "light", "system"] as const).map((option) => (
                  <Button
                    key={option}
                    variant={theme === option ? "secondary" : "outline"}
                    aria-pressed={theme === option}
                    onClick={() => setTheme(option)}
                  >
                    {option === "dark" ? "Dark" : option === "light" ? "Light" : "System"}
                  </Button>
                ))}
              </ButtonGroup>
            </TabsContent>
            <TabsContent value="editor" className="flex flex-col gap-1.5 p-8">
              <h3 className="text-lg font-semibold">Editor</h3>
              <p className="text-sm text-muted-foreground">Writing preferences will be available here.</p>
            </TabsContent>
            {isOwner && username && (
              <TabsContent value="access" className="flex flex-col gap-4 p-8">
                <div className="flex flex-col gap-1.5">
                  <h3 className="text-lg font-semibold">Sharing &amp; access</h3>
                  <p className="text-sm text-muted-foreground">
                    Manage visibility, allowlists, and secrets for {readyNote ? "this note" : "this Treasure"}.
                  </p>
                </div>
                <div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      const targetId = readyNote?.id ?? vault.vault?.id;
                      if (!targetId) return;
                      setSettingsOpen(false);
                      void navigate({
                        to: "/access/$username/$nodeId",
                        params: { username, nodeId: targetId },
                        search: { from: location.pathname },
                      });
                    }}
                  >
                    Open sharing &amp; access
                  </Button>
                </div>
              </TabsContent>
            )}
            <TabsContent value="about" className="flex flex-col gap-1.5 p-8">
              <h3 className="text-lg font-semibold">About DiamoMD</h3>
              <p className="text-sm text-muted-foreground">An inline Markdown editor for simple, shareable notes.</p>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {pendingDelete?.kind === "folder" ? "folder" : "file"}?</AlertDialogTitle>
            <AlertDialogDescription>This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
export default EditorPage;
