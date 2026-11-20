import { Fragment, useEffect, useState } from "react";
import type { FocusEvent, FormEvent, ReactNode } from "react";
import type { ContextTarget, Folder } from "../../types/editor";
import {
  Check,
  ChevronRight,
  FileText,
  Files,
  Folder as FolderIcon,
  FolderOpen,
  Loader2,
  Search,
  Settings,
  TriangleAlert,
} from "lucide-react";
import { canonicalize, validateName } from "@diamomd/shared/names";
import { Link } from "@tanstack/react-router";
import type { AnonymousNoteController, NoteSaveState } from "@/app/hooks/use-anonymous-note";
import type { VaultState } from "@/app/hooks/use-vault";
import { buildTree, collectTreeFiles, type VaultTreeNode } from "@/lib/build-tree";
import { deleteNode, renameNode } from "@/lib/nodes-api";
import { ApiError } from "@/lib/notes-api";
import { createVaultFolder, listVaultNodes } from "@/lib/vaults-api";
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
import { MarkdownPreview } from "@/components/editor/markdown-preview";
import { EditorTabList } from "@/components/editor/editor-tabs";
import { MarkdownEditor } from "@/components/editor/markdown-editor";
import { ViewModeSwitch } from "@/components/editor/view-mode-switch";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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

function FileRow({ name, selected, onClick }: { name: string; selected: boolean; onClick: () => void }) {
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

function RenameInput({
  value,
  onChange,
  onCommit,
}: {
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
}) {
  return (
    <Input
      autoFocus
      className="h-7 px-2 text-sm"
      aria-label="Novo nome"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onCommit}
      onKeyDown={(event) => event.key === "Enter" && onCommit()}
    />
  );
}

type EntryActions = {
  openInTab: (target: ContextTarget) => void;
  newFile: (folderName?: string) => void;
  newFolder: (folderName?: string) => void;
  rename: (target: ContextTarget) => void;
  remove: (target: ContextTarget) => void;
};

function EntryContextMenu({
  target,
  actions,
  className,
  children,
}: {
  target: ContextTarget;
  actions: EntryActions;
  className?: string;
  children: ReactNode;
}) {
  const parentFolder = target.kind === "folder" ? (target.folderName ?? target.name) : target.folderName;

  return (
    <ContextMenu>
      <ContextMenuTrigger className={className}>{children}</ContextMenuTrigger>
      {/* finalFocus={false}: não devolve o foco ao item, senão o input de renomear/criar perde o foco e é cancelado */}
      <ContextMenuContent className="w-48" finalFocus={false}>
        {target.kind === "file" && (
          <ContextMenuItem onClick={() => actions.openInTab(target)}>Open in tab</ContextMenuItem>
        )}
        <ContextMenuItem onClick={() => actions.newFile(parentFolder)}>New file</ContextMenuItem>
        <ContextMenuItem onClick={() => actions.newFolder(parentFolder)}>New folder</ContextMenuItem>
        {target.kind !== "root" && (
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

function TreeNode({
  node,
  parentPath,
  activeCanonicalPath,
  openFolders,
  onToggleFolder,
  onOpenFile,
  actions,
  editingTarget,
  editingValue,
  onEditingValueChange,
  onCommitRename,
  creatingFileFolder,
  inlineFileForm,
  creatingFolderParent,
  inlineFolderForm,
}: {
  node: VaultTreeNode;
  parentPath?: string;
  activeCanonicalPath: string;
  openFolders: readonly string[];
  onToggleFolder: (path: string, open: boolean) => void;
  onOpenFile: (path: string) => void;
  actions: EntryActions;
  editingTarget: ContextTarget | null;
  editingValue: string;
  onEditingValueChange: (value: string) => void;
  onCommitRename: () => void;
  creatingFileFolder?: string;
  inlineFileForm: ReactNode;
  creatingFolderParent?: string;
  inlineFolderForm: ReactNode;
}) {
  const isEditing = editingTarget?.nodeId === node.id;

  if (!node.isFolder) {
    if (isEditing) {
      return <RenameInput value={editingValue} onChange={onEditingValueChange} onCommit={onCommitRename} />;
    }
    const selected = canonicalPath(node.path) === activeCanonicalPath;
    return (
      <EntryContextMenu
        target={{ kind: "file", name: node.displayName, folderName: parentPath, nodeId: node.id, nodePath: node.path }}
        actions={actions}
      >
        <FileRow name={`${node.displayName}.md`} selected={selected} onClick={() => onOpenFile(node.path)} />
      </EntryContextMenu>
    );
  }

  const isOpen = openFolders.includes(node.path);
  return (
    <Collapsible open={isOpen} onOpenChange={(open) => onToggleFolder(node.path, open)}>
      {isEditing ? (
        <RenameInput value={editingValue} onChange={onEditingValueChange} onCommit={onCommitRename} />
      ) : (
        <EntryContextMenu
          target={{
            kind: "folder",
            name: node.displayName,
            folderName: node.path,
            nodeId: node.id,
            nodePath: node.path,
          }}
          actions={actions}
        >
          <CollapsibleTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className="group/folder h-7 w-full justify-start gap-1.5 px-2 font-normal"
              />
            }
          >
            <ChevronRight className="text-muted-foreground transition-transform group-data-panel-open/folder:rotate-90" />
            {isOpen ? <FolderOpen className="text-primary" /> : <FolderIcon className="text-primary" />}
            <span className="truncate">{node.displayName}</span>
          </CollapsibleTrigger>
        </EntryContextMenu>
      )}
      <CollapsibleContent className="ml-3.5 flex flex-col gap-px border-l border-border pl-2">
        {node.children.map((child) => (
          <TreeNode
            key={child.id}
            node={child}
            parentPath={node.path}
            activeCanonicalPath={activeCanonicalPath}
            openFolders={openFolders}
            onToggleFolder={onToggleFolder}
            onOpenFile={onOpenFile}
            actions={actions}
            editingTarget={editingTarget}
            editingValue={editingValue}
            onEditingValueChange={onEditingValueChange}
            onCommitRename={onCommitRename}
            creatingFileFolder={creatingFileFolder}
            inlineFileForm={inlineFileForm}
            creatingFolderParent={creatingFolderParent}
            inlineFolderForm={inlineFolderForm}
          />
        ))}
        {creatingFileFolder === node.path && inlineFileForm}
        {creatingFolderParent === node.path && inlineFolderForm}
      </CollapsibleContent>
    </Collapsible>
  );
}

function NoteLoading() {
  return (
    <div
      className="flex min-h-0 flex-1 items-center justify-center gap-2 rounded-2xl border border-border bg-card text-sm text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="size-4 animate-spin" aria-hidden />
      Loading note…
    </div>
  );
}

function NoteLoadError({
  message,
  onRetry,
  fallbackPath,
}: {
  message: string;
  onRetry: () => void;
  fallbackPath?: string;
}) {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card px-6 text-center"
      role="alert"
    >
      <TriangleAlert className="size-5 text-destructive" aria-hidden />
      <div className="space-y-1">
        <p className="text-sm font-medium">Couldn't load this note</p>
        <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      </div>
      {fallbackPath ? (
        <Button variant="outline" size="sm" render={<Link to="/a/$" params={{ _splat: fallbackPath }} />}>
          Back to Welcome
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

function SaveStatus({ state }: { state: NoteSaveState }) {
  if (state === "idle") return null;

  return (
    <div className="ml-auto flex shrink-0 items-center gap-1.5 text-sm" aria-live="polite">
      {state === "saving" && (
        <>
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">Saving…</span>
        </>
      )}
      {state === "saved" && (
        <>
          <Check className="size-3.5 text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">Saved</span>
        </>
      )}
      {state === "error" && (
        <>
          <TriangleAlert className="size-3.5 text-destructive" aria-hidden />
          <span className="text-destructive">Couldn't save. Your next edit will retry.</span>
        </>
      )}
    </div>
  );
}

const DEFAULT_FILES = ["Welcome.md", "Getting started.md"];
const DEFAULT_FOLDERS: Folder[] = [{ name: "Projects", files: ["roadmap.md", "ideas.md"] }];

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
  anonymousNote,
  vault,
}: {
  username?: string;
  notePath: string;
  activeFilePath?: string;
  onNavigateNote?: (subPath: string, options?: { replace?: boolean }) => void;
  anonymousNote?: AnonymousNoteController;
  vault?: VaultState;
}) {
  const { theme, setTheme } = useTheme();
  const isVaultMode = vault !== undefined;
  const readyNote = anonymousNote?.load.status === "ready" ? anonymousNote.load.note : undefined;
  const initialTabKey = activeFilePath ? toTabKey(activeFilePath) : "";
  const [markdown, setMarkdown] = useState("# Testing write\n\nTest No Bold");
  const [edited, setEdited] = useState<{ noteId: string; text: string } | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>(() => (initialTabKey ? [initialTabKey] : []));
  const [activeTab, setActiveTab] = useState(() => initialTabKey);
  const [syncedFilePath, setSyncedFilePath] = useState(activeFilePath);
  const [previewing, setPreviewing] = useState(false);
  const [tabContents, setTabContents] = useState<Record<string, string>>({});
  const [activePanel, setActivePanel] = useState<"explorer" | "search">("explorer");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsCategory, setSettingsCategory] = useState<"appearance" | "editor" | "about">("appearance");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFile, setSelectedFile] = useState(() => initialTabKey);
  const [files, setFiles] = useState(DEFAULT_FILES);
  const [folders, setFolders] = useState<Folder[]>(DEFAULT_FOLDERS);
  const [openFolders, setOpenFolders] = useState<string[]>(() =>
    isVaultMode ? ancestorPaths(activeFilePath ?? "") : ["Projects"],
  );
  const [newFileName, setNewFileName] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFileFolder, setCreatingFileFolder] = useState<string | undefined>();
  const [creatingFolderParent, setCreatingFolderParent] = useState<string | undefined>();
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
      if (isVaultMode) {
        const ancestors = ancestorPaths(activeFilePath);
        if (ancestors.length > 0) {
          setOpenFolders((current) => {
            const missing = ancestors.filter((path) => !current.includes(path));
            return missing.length > 0 ? [...current, ...missing] : current;
          });
        }
      }
    }
  }

  const prefix = username ? ["u", username] : ["a"];
  const currentMarkdown = readyNote ? (edited?.noteId === readyNote.id ? edited.text : readyNote.text) : markdown;
  const vaultTree =
    isVaultMode && vault.status === "ready" && vault.vault ? buildTree(vault.nodes, vault.vault.id) : [];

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
    onNavigateNote?.(stripMdExtension(subPath));
  }

  function openFile(file: string, folderName?: string, addToTabs = false, initialContent?: string) {
    const tabName = folderName ? `${folderName}/${file}` : file;
    if (!onNavigateNote) {
      // Prioridade: o que já foi digitado nessa aba > conteúdo inicial (arquivo novo) > texto de exemplo.
      const content =
        tabContents[tabName] ??
        initialContent ??
        (folderName
          ? `# ${file.replace(".md", "")}\n\nWrite your markdown here.`
          : file === "Welcome.md"
            ? "# Testing write\n\nTest No Bold"
            : "# Getting started\n\nWrite your markdown here.");
      setMarkdown(content);
      setTabContents((current) => (tabName in current ? current : { ...current, [tabName]: content }));
    }
    setSelectedFile(tabName);
    setActiveTab(tabName);
    setOpenTabs((current) => {
      if (current.includes(tabName)) return current;
      if (addToTabs) return [...current, tabName];
      if (current.length === 0) return [tabName];
      return current.map((tab) => (tab === activeTab ? tabName : tab));
    });
    if (folderName) setOpenFolders((current) => (current.includes(folderName) ? current : [...current, folderName]));
    setActivePanel("explorer");
    onNavigateNote?.(stripMdExtension(tabName));
  }

  // Botão "+" das abas: cria "Untitled.md" (ou "Untitled 1.md", ...) na raiz e já abre numa aba nova.
  function createUntitledFile() {
    if (isVaultMode) {
      const vaultId = vault.vault?.id;
      const rootNames = new Set(
        vaultId ? vault.nodes.filter((node) => node.parentId === vaultId).map((node) => node.name) : [],
      );
      let candidate = "Untitled";
      for (let n = 1; rootNames.has(canonicalize(candidate)); n++) candidate = `Untitled ${n}`;
      openVaultFile(candidate, true);
      return;
    }
    let fileName = "Untitled.md";
    for (let n = 1; files.includes(fileName); n++) fileName = `Untitled ${n}.md`;
    setFiles((current) => [...current, fileName]);
    openFile(fileName, undefined, true, "");
  }

  function closeTab(tabName: string) {
    if (onNavigateNote && openTabs.length <= 1) return;
    const remaining = openTabs.filter((tab) => tab !== tabName);
    setOpenTabs(remaining);
    if (activeTab === tabName) {
      const nextTab = remaining[remaining.length - 1];
      if (nextTab) selectTab(nextTab);
      else {
        setActiveTab("");
        setSelectedFile("");
        setMarkdown("");
      }
    }
  }

  // Chave da aba de um arquivo: "pasta/arquivo" dentro de pasta, ou só "arquivo" na raiz.
  const fileKey = (file: string, folderName?: string) => (folderName ? `${folderName}/${file}` : file);

  // Renomear arquivo/pasta: as abas, a seleção e o texto digitado passam a usar o nome novo.
  function remapTabs(remap: (key: string) => string) {
    setOpenTabs((current) => current.map(remap));
    setActiveTab(remap);
    setSelectedFile(remap);
    setTabContents((current) => Object.fromEntries(Object.entries(current).map(([key, text]) => [remap(key), text])));
  }

  // Excluir arquivo/pasta: fecha as abas afetadas e descarta o texto delas
  // (senão um arquivo recriado com o mesmo nome "ressuscitaria" o conteúdo antigo).
  function removeTabs(shouldRemove: (key: string) => boolean) {
    const remaining = openTabs.filter((tab) => !shouldRemove(tab));
    setOpenTabs(remaining);
    setTabContents((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !shouldRemove(key))));
    if (!shouldRemove(activeTab)) return;
    const nextTab = remaining[remaining.length - 1] ?? "";
    setActiveTab(nextTab);
    setSelectedFile(nextTab);
    setMarkdown(tabContents[nextTab] ?? "");
  }

  function selectTab(tabName: string) {
    setActiveTab(tabName);
    setSelectedFile(tabName);
    if (!onNavigateNote) setMarkdown(tabContents[tabName] ?? "");
    onNavigateNote?.(stripMdExtension(tabName));
  }

  function createFileIn(folderName?: string) {
    setCreatingFileFolder(folderName);
    if (folderName) setOpenFolders((current) => (current.includes(folderName) ? current : [...current, folderName]));
    setNewFileName(" ");
  }

  function createFolderFromMenu(folderName?: string) {
    setCreatingFolderParent(folderName);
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

    if (isVaultMode) {
      setEditingTarget(null);
      const typedName = stripMdExtension(typedRaw);
      if (!typedName || typedName === target.name || !target.nodeId || !target.nodePath) return;

      const parsed = validateName(typedName);
      if (!parsed.ok) {
        setSidebarError(parsed.error.message);
        return;
      }

      try {
        const updated = await renameNode(target.nodeId, typedName);
        vault.updateNode(updated.id, { name: updated.name, displayName: updated.displayName });

        const oldPath = target.nodePath;
        const slashIndex = oldPath.lastIndexOf("/");
        const newPath =
          slashIndex === -1 ? updated.displayName : `${oldPath.slice(0, slashIndex)}/${updated.displayName}`;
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
          const nextSubPath = stripMdExtension(nextActive);
          setActiveTab(nextActive);
          setSelectedFile(nextActive);
          setSyncedFilePath(nextSubPath);
          onNavigateNote?.(nextSubPath, { replace: true });
        } else if (selectedFile === oldTab) {
          setSelectedFile(newTab);
        }
      } catch (error) {
        if (error instanceof ApiError && error.code === "NAME_CONFLICT") {
          setSidebarError("An item with this name already exists in this folder");
        } else if (error instanceof ApiError && error.code === "NODE_NOT_FOUND") {
          setSidebarError("This item no longer exists.");
        } else {
          setSidebarError("Couldn't rename this item.");
        }
      }
      return;
    }

    const name = target.kind === "file" && !typedRaw.toLowerCase().endsWith(".md") ? `${typedRaw}.md` : typedRaw;
    if (name === target.name) return setEditingTarget(null);
    const siblings =
      target.kind === "folder"
        ? folders.map((folder) => folder.name)
        : target.folderName
          ? (folders.find((folder) => folder.name === target.folderName)?.files ?? [])
          : files;
    if (siblings.includes(name)) return setEditingTarget(null); // já existe um item com esse nome
    if (target.kind === "folder") {
      remapTabs((key) => (key.startsWith(`${target.name}/`) ? `${name}/${key.slice(target.name.length + 1)}` : key));
      setFolders((current) => current.map((folder) => (folder.name === target.name ? { ...folder, name } : folder)));
      setOpenFolders((current) => current.map((folderName) => (folderName === target.name ? name : folderName)));
    } else {
      const from = fileKey(target.name, target.folderName);
      const to = fileKey(name, target.folderName);
      remapTabs((key) => (key === from ? to : key));
      if (target.folderName)
        setFolders((current) =>
          current.map((folder) =>
            folder.name === target.folderName
              ? { ...folder, files: folder.files.map((file) => (file === target.name ? name : file)) }
              : folder,
          ),
        );
      else setFiles((current) => current.map((file) => (file === target.name ? name : file)));
    }
    setEditingTarget(null);
  }

  function requestDelete(target: ContextTarget) {
    if (target.kind === "root") return;
    setPendingDelete(target);
    setDeleteOpen(true);
  }

  async function confirmDelete() {
    const target = pendingDelete;
    if (!target) return;

    if (isVaultMode) {
      if (!target.nodeId || !target.nodePath) {
        setDeleteOpen(false);
        return;
      }

      const targetId = target.nodeId;
      const targetPath = target.nodePath;

      // Collect target and all descendant node ids so pending saves cannot resurrect deleted notes.
      const toDiscard = new Set<string>([targetId]);
      let added = true;
      while (added) {
        added = false;
        for (const node of vault.nodes) {
          if (node.parentId && toDiscard.has(node.parentId) && !toDiscard.has(node.id)) {
            toDiscard.add(node.id);
            added = true;
          }
        }
      }
      for (const id of toDiscard) anonymousNote?.discard?.(id);

      try {
        await deleteNode(targetId);
      } catch (error) {
        const alreadyGone = error instanceof ApiError && error.status === 404 && error.code === "NODE_NOT_FOUND";
        if (!alreadyGone) {
          setSidebarError("Couldn't delete this item.");
          setDeleteOpen(false);
          return;
        }
      }

      vault.removeNodes(targetId);
      const targetTab = toTabKey(targetPath);
      const shouldRemoveTab = (key: string) =>
        target.kind === "folder" ? key.startsWith(`${targetPath}/`) : key === targetTab;

      const remaining = openTabs.filter((tab) => !shouldRemoveTab(tab));
      setOpenTabs(remaining);
      if (target.kind === "folder") {
        setOpenFolders((current) =>
          current.filter((path) => path !== targetPath && !path.startsWith(`${targetPath}/`)),
        );
      }

      if (shouldRemoveTab(activeTab)) {
        const nextTab = remaining[remaining.length - 1];
        if (nextTab) {
          selectTab(nextTab);
        } else {
          setActiveTab("");
          setSelectedFile("");
          onNavigateNote?.("Welcome", { replace: true });
        }
      }
      setDeleteOpen(false);
      return;
    }

    if (target.kind === "folder") setFolders((current) => current.filter((folder) => folder.name !== target.name));
    else if (target.folderName)
      setFolders((current) =>
        current.map((folder) =>
          folder.name === target.folderName
            ? { ...folder, files: folder.files.filter((file) => file !== target.name) }
            : folder,
        ),
      );
    else setFiles((current) => current.filter((file) => file !== target.name));
    if (target.kind === "folder") removeTabs((key) => key.startsWith(`${target.name}/`));
    else {
      const deletedKey = fileKey(target.name, target.folderName);
      removeTabs((key) => key === deletedKey);
    }
    setDeleteOpen(false);
  }

  function createFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFileName.trim();
    if (!name) return;
    const folderName = creatingFileFolder;
    if (isVaultMode) {
      const cleanName = stripMdExtension(name);
      if (!cleanName) return;
      const subPath = folderName ? `${folderName}/${cleanName}` : cleanName;
      setCreatingFileFolder(undefined);
      setNewFileName("");
      setNewFolderName("");
      openVaultFile(subPath, true);
      return;
    }
    const fileName = name.endsWith(".md") ? name : `${name}.md`;
    const exists = folderName
      ? (folders.find((folder) => folder.name === folderName)?.files.includes(fileName) ?? false)
      : files.includes(fileName);
    if (!exists) {
      if (folderName)
        setFolders((current) =>
          current.map((folder) =>
            folder.name === folderName ? { ...folder, files: [...folder.files, fileName] } : folder,
          ),
        );
      else setFiles((current) => [...current, fileName]);
    }
    setCreatingFileFolder(undefined);
    setNewFileName("");
    setNewFolderName("");
    // Arquivo novo abre vazio numa aba nova; se o nome já existia, só abre o que já está lá.
    openFile(fileName, folderName, true, exists ? undefined : "");
  }

  async function createFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;

    if (isVaultMode) {
      const vaultId = vault.vault?.id;
      if (!vaultId) return;

      const parsed = validateName(name);
      if (!parsed.ok) {
        setSidebarError(parsed.error.message);
        return;
      }

      const parentPath = creatingFolderParent;
      const relativePath = parentPath ? `${parentPath}/${name}` : name;
      setNewFolderName("");
      setCreatingFolderParent(undefined);

      try {
        const created = await createVaultFolder(vaultId, relativePath);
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

        const folderPath = created.displayPath.join("/");
        const toOpen = [...ancestorPaths(folderPath), folderPath];
        setOpenFolders((current) => {
          const missing = toOpen.filter((path) => !current.includes(path));
          return missing.length > 0 ? [...current, ...missing] : current;
        });
      } catch (error) {
        if (error instanceof ApiError && (error.code === "NAME_CONFLICT" || error.status === 409)) {
          setSidebarError("A note with this name already exists");
        } else {
          setSidebarError(error instanceof Error ? error.message : "Couldn't create folder.");
        }
      }
      return;
    }

    if (folders.some((folder) => folder.name === name)) return;
    setFolders((current) => [...current, { name, files: [] }]);
    setOpenFolders((current) => [...current, name]);
    setNewFolderName("");
  }

  function cancelInlineCreate() {
    setNewFileName("");
    setNewFolderName("");
    setCreatingFileFolder(undefined);
    setCreatingFolderParent(undefined);
  }

  function cancelOnOutsideFocus(event: FocusEvent<HTMLFormElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) cancelInlineCreate();
  }

  const entryActions: EntryActions = {
    openInTab: (target) => {
      if (isVaultMode) {
        const subPath = target.folderName ? `${target.folderName}/${target.name}` : target.name;
        openVaultFile(subPath, true);
      } else {
        openFile(target.name, target.folderName, true);
      }
    },
    newFile: createFileIn,
    newFolder: createFolderFromMenu,
    rename: renameTarget,
    remove: requestDelete,
  };

  const inlineFileForm = (
    <form className="my-1 flex gap-1.5" onSubmit={createFile} onBlur={cancelOnOutsideFocus}>
      <Input
        autoFocus
        className="h-7 px-2 text-sm"
        value={newFileName.trimStart()}
        onChange={(event) => setNewFileName(event.target.value)}
        placeholder="Nome do arquivo"
        aria-label="Nome do novo arquivo"
      />
      <Button type="submit" size="xs" variant="secondary" className="h-7">
        Criar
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
        placeholder="Nome da pasta"
        aria-label="Nome da nova pasta"
      />
      <Button type="submit" size="xs" variant="secondary" className="h-7">
        Criar
      </Button>
    </form>
  );

  const query = searchQuery.trim().toLowerCase();
  const vaultSearchResults =
    isVaultMode && query ? collectTreeFiles(vaultTree).filter((node) => node.path.toLowerCase().includes(query)) : [];
  const searchResults =
    !isVaultMode && query
      ? [
          ...files
            .filter((file) => file.toLowerCase().includes(query))
            .map((file) => ({ file, folderName: undefined })),
          ...folders.flatMap((folder) =>
            folder.files
              .filter((file) => file.toLowerCase().includes(query))
              .map((file) => ({ file, folderName: folder.name as string | undefined })),
          ),
        ]
      : [];

  return (
    <main className="min-h-screen min-w-80 overflow-hidden bg-background text-foreground">
      <header className="relative flex h-18 items-center gap-6 border-b border-border bg-background px-6">
        <Link className="inline-flex h-10 shrink-0 items-center text-current" to="/" aria-label="DiamoMD, Home">
          <DiamomdLockup height={32} />
        </Link>
        <div
          className="flex min-w-0 items-center gap-3 overflow-hidden text-2xl font-light whitespace-nowrap text-muted-foreground italic"
          aria-label={`Caminho da nota ${notePath}`}
        >
          {[...prefix, ...notePath.split("/").filter(Boolean)].map((part, i) => (
            <Fragment key={i}>
              <span>/</span>
              <span>{part}</span>
            </Fragment>
          ))}
        </div>
        {readyNote && anonymousNote && <SaveStatus state={anonymousNote.save} />}
      </header>
      <div className="flex h-[calc(100vh-72px)] min-h-125 items-center p-1">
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
                  isVaultMode ? (
                    <div className="flex flex-col gap-px">
                      {vaultTree.map((node) => (
                        <TreeNode
                          key={node.id}
                          node={node}
                          activeCanonicalPath={canonicalPath(activeFilePath ?? "")}
                          openFolders={openFolders}
                          onToggleFolder={(path, open) =>
                            setOpenFolders((current) =>
                              open
                                ? current.includes(path)
                                  ? current
                                  : [...current, path]
                                : current.filter((item) => item !== path),
                            )
                          }
                          onOpenFile={(path) => openVaultFile(path)}
                          actions={entryActions}
                          editingTarget={editingTarget}
                          editingValue={editingValue}
                          onEditingValueChange={setEditingValue}
                          onCommitRename={commitRename}
                          creatingFileFolder={creatingFileFolder}
                          inlineFileForm={inlineFileForm}
                          creatingFolderParent={creatingFolderParent}
                          inlineFolderForm={inlineFolderForm}
                        />
                      ))}
                      {!creatingFileFolder && newFileName !== "" && inlineFileForm}
                      {!creatingFolderParent && newFolderName !== "" && inlineFolderForm}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-px">
                      {files.map((file) =>
                        editingTarget?.kind === "file" && editingTarget.name === file && !editingTarget.folderName ? (
                          <RenameInput
                            key={file}
                            value={editingValue}
                            onChange={setEditingValue}
                            onCommit={commitRename}
                          />
                        ) : (
                          <EntryContextMenu key={file} target={{ kind: "file", name: file }} actions={entryActions}>
                            <FileRow name={file} selected={selectedFile === file} onClick={() => openFile(file)} />
                          </EntryContextMenu>
                        ),
                      )}
                      {!creatingFileFolder && newFileName !== "" && inlineFileForm}
                      {folders.map((folder) => {
                        const isOpen = openFolders.includes(folder.name);
                        return (
                          <Collapsible
                            key={folder.name}
                            open={isOpen}
                            onOpenChange={(open) =>
                              setOpenFolders((current) =>
                                open
                                  ? current.includes(folder.name)
                                    ? current
                                    : [...current, folder.name]
                                  : current.filter((name) => name !== folder.name),
                              )
                            }
                          >
                            {editingTarget?.kind === "folder" && editingTarget.name === folder.name ? (
                              <RenameInput value={editingValue} onChange={setEditingValue} onCommit={commitRename} />
                            ) : (
                              <EntryContextMenu target={{ kind: "folder", name: folder.name }} actions={entryActions}>
                                <CollapsibleTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="group/folder h-7 w-full justify-start gap-1.5 px-2 font-normal"
                                    />
                                  }
                                >
                                  <ChevronRight className="text-muted-foreground transition-transform group-data-panel-open/folder:rotate-90" />
                                  {isOpen ? (
                                    <FolderOpen className="text-primary" />
                                  ) : (
                                    <FolderIcon className="text-primary" />
                                  )}
                                  <span className="truncate">{folder.name}</span>
                                </CollapsibleTrigger>
                              </EntryContextMenu>
                            )}
                            <CollapsibleContent className="ml-3.5 flex flex-col gap-px border-l border-border pl-2">
                              {folder.files.map((file) =>
                                editingTarget?.folderName === folder.name && editingTarget.name === file ? (
                                  <RenameInput
                                    key={file}
                                    value={editingValue}
                                    onChange={setEditingValue}
                                    onCommit={commitRename}
                                  />
                                ) : (
                                  <EntryContextMenu
                                    key={file}
                                    target={{ kind: "file", name: file, folderName: folder.name }}
                                    actions={entryActions}
                                  >
                                    <FileRow
                                      name={file}
                                      selected={selectedFile === `${folder.name}/${file}`}
                                      onClick={() => openFile(file, folder.name)}
                                    />
                                  </EntryContextMenu>
                                ),
                              )}
                              {creatingFileFolder === folder.name && newFileName !== "" && inlineFileForm}
                              {folder.files.length === 0 && !creatingFileFolder && (
                                <span className="px-2 py-1 text-sm text-muted-foreground italic">Empty folder</span>
                              )}
                            </CollapsibleContent>
                          </Collapsible>
                        );
                      })}
                      {newFolderName !== "" && inlineFolderForm}
                    </div>
                  )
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
                        aria-label="Buscar arquivos"
                      />
                    </InputGroup>
                    {query && (
                      <div className="flex flex-col gap-px">
                        {isVaultMode
                          ? vaultSearchResults.map((node) => (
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
                            ))
                          : searchResults.map(({ file, folderName }) => (
                              <Button
                                key={`${folderName ?? ""}/${file}`}
                                variant="ghost"
                                size="sm"
                                className="h-7 w-full justify-start gap-2 px-2 font-normal text-muted-foreground"
                                onClick={() => openFile(file, folderName)}
                              >
                                <FileText />
                                <span className="truncate">{folderName ? `${folderName} / ${file}` : file}</span>
                              </Button>
                            ))}
                        {(isVaultMode ? vaultSearchResults.length : searchResults.length) === 0 && (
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
        <section
          className="relative flex h-full max-h-[982px] w-[calc(100%-355px)] min-w-0 flex-col items-stretch justify-center overflow-hidden p-1 [scrollbar-width:none] max-[900px]:w-[calc(100%-230px)] [&::-webkit-scrollbar]:hidden"
          aria-label="Editor markdown"
        >
          {anonymousNote?.load.status === "loading" || anonymousNote?.load.status === "idle" ? (
            <NoteLoading />
          ) : anonymousNote?.load.status === "error" ? (
            <NoteLoadError
              message={anonymousNote.load.message}
              onRetry={anonymousNote.retry}
              fallbackPath={
                anonymousNote.load.fallbackSubPath
                  ? `${notePath.split("/")[0]}/${anonymousNote.load.fallbackSubPath}`
                  : undefined
              }
            />
          ) : (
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
                  onNew={createUntitledFile}
                  canClose={(tab) => !onNavigateNote || openTabs.length > 1 || tab !== activeTab}
                />
              )}
              {activeTab && (
                <TabsContent
                  value={activeTab}
                  className="@container relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-2xl border border-t-0 border-border bg-card"
                >
                  {/* Flutua no canto do painel (fora do fluxo) para a área de escrita ficar colada nas abas.
                    Em painéis estreitos a coluna de texto encosta na borda; aí o switch sai da frente da barra de rolagem. */}
                  <ViewModeSwitch
                    className="absolute top-2.5 right-4 z-10 flex @max-[920px]:right-[calc((100cqw-min(760px,100cqw-64px))/2+1.25rem)]"
                    previewing={previewing}
                    onPreviewingChange={setPreviewing}
                  />
                  {/* O editor continua montado (só escondido) para manter o desfazer, o cursor e o texto.
                O `key` recria o editor a cada aba, então cada arquivo tem seu próprio histórico de desfazer. */}
                  <MarkdownEditor
                    key={readyNote ? readyNote.id : activeTab}
                    value={currentMarkdown}
                    onChange={(value) => {
                      if (readyNote) {
                        setEdited({ noteId: readyNote.id, text: value });
                        anonymousNote?.change(value);
                      } else {
                        setMarkdown(value);
                        setTabContents((current) => ({ ...current, [activeTab]: value }));
                      }
                    }}
                    className={cn(
                      "mx-auto min-h-0 w-[min(760px,calc(100%-64px))] flex-1 border-x border-border",
                      previewing && "hidden",
                    )}
                  />
                  {/* Mesma rolagem nativa do editor: a barra fica na borda da coluna de escrita, não do painel. */}
                  {previewing && (
                    <div
                      tabIndex={0}
                      aria-label="Viewer"
                      className="mx-auto min-h-0 w-[min(760px,calc(100%-64px))] flex-1 overflow-y-scroll border-x border-border px-18 pt-13 pb-40 outline-none [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
                    >
                      {currentMarkdown.trim() ? (
                        <MarkdownPreview value={currentMarkdown} />
                      ) : (
                        <p className="text-muted-foreground">Nothing to preview yet.</p>
                      )}
                    </div>
                  )}
                </TabsContent>
              )}
            </Tabs>
          )}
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
            <AlertDialogTitle>Excluir {pendingDelete?.kind === "folder" ? "pasta" : "arquivo"}?</AlertDialogTitle>
            <AlertDialogDescription>Esta ação não poderá ser desfeita.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
export default EditorPage;
