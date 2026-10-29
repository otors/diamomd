import { Fragment, useState } from "react";
import type { FocusEvent, FormEvent, ReactNode } from "react";
import type { ContextTarget, Folder } from "../../types/editor";
import {
  ChevronRight,
  FileText,
  Files,
  Folder as FolderIcon,
  FolderOpen,
  Search,
  Settings,
  X,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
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
  newFolder: () => void;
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
  return (
    <ContextMenu>
      <ContextMenuTrigger className={className}>{children}</ContextMenuTrigger>
      {/* finalFocus={false}: não devolve o foco ao item, senão o input de renomear/criar perde o foco e é cancelado */}
      <ContextMenuContent className="w-48" finalFocus={false}>
        {target.kind === "file" && (
          <ContextMenuItem onClick={() => actions.openInTab(target)}>Open in tab</ContextMenuItem>
        )}
        <ContextMenuItem onClick={() => actions.newFile(target.kind === "folder" ? target.name : target.folderName)}>
          New file
        </ContextMenuItem>
        <ContextMenuItem onClick={actions.newFolder}>New folder</ContextMenuItem>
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

function EditorPage({ username, notePath }: { username?: string; notePath: string }) {
  const { theme, setTheme } = useTheme();
  const [markdown, setMarkdown] = useState("# Testing write\n\nTest No Bold");
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [tabContents, setTabContents] = useState<Record<string, string>>({});
  const [activePanel, setActivePanel] = useState<"explorer" | "search">("explorer");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsCategory, setSettingsCategory] = useState<"appearance" | "editor" | "about">("appearance");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFile, setSelectedFile] = useState("");
  const [files, setFiles] = useState(["Welcome.md", "Getting started.md"]);
  const [folders, setFolders] = useState<Folder[]>([{ name: "Projects", files: ["roadmap.md", "ideas.md"] }]);
  const [openFolders, setOpenFolders] = useState<string[]>(["Projects"]);
  const [newFileName, setNewFileName] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFileFolder, setCreatingFileFolder] = useState<string | undefined>();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ContextTarget | null>(null);
  const [editingTarget, setEditingTarget] = useState<ContextTarget | null>(null);
  const [editingValue, setEditingValue] = useState("");

  const prefix = username ? ["u", username] : ["a"];

  function openFile(file: string, folderName?: string, addToTabs = false) {
    const tabName = folderName ? `${folderName}/${file}` : file;
    const content = folderName
      ? `# ${file.replace(".md", "")}\n\nWrite your markdown here.`
      : file === "Welcome.md"
        ? "# Testing write\n\nTest No Bold"
        : "# Getting started\n\nWrite your markdown here.";
    setMarkdown(content);
    setTabContents((current) => (current[tabName] ? current : { ...current, [tabName]: content }));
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
  }

  function closeTab(tabName: string) {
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

  function selectTab(tabName: string) {
    setActiveTab(tabName);
    setSelectedFile(tabName);
    setMarkdown(tabContents[tabName] ?? "");
  }

  function createFileIn(folderName?: string) {
    setCreatingFileFolder(folderName);
    if (folderName) setOpenFolders((current) => (current.includes(folderName) ? current : [...current, folderName]));
    setNewFileName(" ");
  }

  function createFolderFromMenu() {
    setNewFolderName(" ");
  }

  function renameTarget(target: ContextTarget) {
    setEditingTarget(target);
    setEditingValue(target.name);
  }

  function commitRename() {
    const target = editingTarget;
    const typedName = editingValue.trim();
    if (!target || !typedName) return setEditingTarget(null);
    const name = target.kind === "file" && !typedName.toLowerCase().endsWith(".md") ? `${typedName}.md` : typedName;
    if (name === target.name) return setEditingTarget(null);
    if (target.kind === "folder") {
      setFolders((current) => current.map((folder) => (folder.name === target.name ? { ...folder, name } : folder)));
      setOpenFolders((current) => current.map((folderName) => (folderName === target.name ? name : folderName)));
    } else if (target.folderName)
      setFolders((current) =>
        current.map((folder) =>
          folder.name === target.folderName
            ? { ...folder, files: folder.files.map((file) => (file === target.name ? name : file)) }
            : folder,
        ),
      );
    else setFiles((current) => current.map((file) => (file === target.name ? name : file)));
    setEditingTarget(null);
  }

  function requestDelete(target: ContextTarget) {
    if (target.kind === "root") return;
    setPendingDelete(target);
    setDeleteOpen(true);
  }

  function confirmDelete() {
    const target = pendingDelete;
    if (!target) return;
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
    setDeleteOpen(false);
  }

  function createFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFileName.trim();
    if (!name) return;
    const fileName = name.endsWith(".md") ? name : `${name}.md`;
    if (creatingFileFolder)
      setFolders((current) =>
        current.map((folder) =>
          folder.name === creatingFileFolder ? { ...folder, files: [...folder.files, fileName] } : folder,
        ),
      );
    else setFiles((current) => [...current, fileName]);
    setCreatingFileFolder(undefined);
    setNewFileName("");
    setNewFolderName("");
  }

  function createFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name || folders.some((folder) => folder.name === name)) return;
    setFolders((current) => [...current, { name, files: [] }]);
    setOpenFolders((current) => [...current, name]);
    setNewFolderName("");
  }

  function cancelInlineCreate() {
    setNewFileName("");
    setNewFolderName("");
    setCreatingFileFolder(undefined);
  }

  function cancelOnOutsideFocus(event: FocusEvent<HTMLFormElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) cancelInlineCreate();
  }

  const entryActions: EntryActions = {
    openInTab: (target) => openFile(target.name, target.folderName, true),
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
  const searchResults = query
    ? [
        ...files.filter((file) => file.toLowerCase().includes(query)).map((file) => ({ file, folderName: undefined })),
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
            <ScrollArea className="min-h-0 flex-1">
              <div className="min-h-full p-3">
                {activePanel === "explorer" ? (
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
                        {searchResults.map(({ file, folderName }) => (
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
                        {searchResults.length === 0 && (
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
          <Tabs
            value={activeTab}
            onValueChange={(value) => selectTab(value as string)}
            className="min-h-0 flex-1 gap-0"
          >
            {openTabs.length > 0 && (
              <div className="flex shrink-0 items-stretch rounded-t-xl border border-b-0 border-border bg-background">
                <TabsList className="h-9.5 min-w-0 flex-1 justify-start gap-0 overflow-x-auto rounded-none rounded-tl-xl border-0 bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {openTabs.map((tab) => (
                    <div className="relative h-full shrink-0" key={tab}>
                      <TabsTrigger
                        value={tab}
                        className="h-full w-45 justify-start rounded-none border-0 border-r border-border px-3 pr-8 text-xs font-normal text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-[inset_0_2px_0_var(--primary)] dark:data-active:border-border dark:data-active:bg-card"
                      >
                        <span className="truncate">{tab.split("/").pop()}</span>
                      </TabsTrigger>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        onClick={() => closeTab(tab)}
                        aria-label={`Fechar ${tab}`}
                      >
                        <X />
                      </Button>
                    </div>
                  ))}
                </TabsList>
              </div>
            )}
            {activeTab && (
              <TabsContent
                value={activeTab}
                className="@container relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-2xl border border-border bg-card"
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
                  key={activeTab}
                  value={markdown}
                  onChange={(value) => {
                    setMarkdown(value);
                    setTabContents((current) => ({ ...current, [activeTab]: value }));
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
                    {markdown.trim() ? (
                      <MarkdownPreview value={markdown} />
                    ) : (
                      <p className="text-muted-foreground">Nothing to preview yet.</p>
                    )}
                  </div>
                )}
              </TabsContent>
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