import { Fragment, useMemo, useState } from "react";
import type { FocusEvent, FormEvent, MouseEvent } from "react";
import type { ContextTarget, Dialog, Folder } from "../../types/editor";
import { Files, Search, Settings } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { DiamomdLockup } from "@/components/icons/diamomd-lockup";
import { useTheme } from "@/components/theme-provider";
import { cn } from "@/lib/utils";

import "@/index.css";

function EditorPage({ username, notePath }: { username?: string; notePath: string }) {
  const { theme, setTheme, resolvedTheme } = useTheme();
  // TODO(passo 5): remover junto com o index.css (só alimenta o CSS legado `.light-editor`)
  const lightMode = resolvedTheme === "light";
  const [markdown, setMarkdown] = useState("# Testing write\n\nTest No Bold");
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState("");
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
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; target: ContextTarget } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [editingTarget, setEditingTarget] = useState<ContextTarget | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const preview = useMemo(() => markdown.split("\n"), [markdown]);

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

  function openContextMenu(event: MouseEvent, target: ContextTarget) {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({
      x: Math.min(event.clientX, window.innerWidth - 210),
      y: Math.min(event.clientY, window.innerHeight - 180),
      target,
    });
  }

  function closeContextMenu() {
    setContextMenu(null);
  }

  function createFileIn(folderName?: string) {
    setCreatingFileFolder(folderName);
    if (folderName) setOpenFolders((current) => (current.includes(folderName) ? current : [...current, folderName]));
    setNewFileName(" ");
    closeContextMenu();
  }

  function createFolderFromMenu() {
    setNewFolderName(" ");
    closeContextMenu();
  }

  function renameTarget(target: ContextTarget) {
    setEditingTarget(target);
    setEditingValue(target.name);
    closeContextMenu();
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

  function deleteTarget(target: ContextTarget) {
    if (target.kind === "root") return closeContextMenu();
    setDialog({ kind: "delete", target, value: "" });
    closeContextMenu();
  }

  function confirmDelete() {
    const target = dialog?.target;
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
    setDialog(null);
  }

  function submitDialog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;
    const name = dialog.value.trim();
    if (!name) return;
    if (dialog.kind === "create-folder") {
      if (folders.some((folder) => folder.name === name)) return;
      setFolders((current) => [...current, { name, files: [] }]);
      setOpenFolders((current) => [...current, name]);
    } else {
      const fileName = name.endsWith(".md") ? name : `${name}.md`;
      if (dialog.folderName) {
        setFolders((current) =>
          current.map((folder) =>
            folder.name === dialog.folderName ? { ...folder, files: [...folder.files, fileName] } : folder,
          ),
        );
        setOpenFolders((current) =>
          current.includes(dialog.folderName!) ? current : [...current, dialog.folderName!],
        );
      } else setFiles((current) => [...current, fileName]);
    }
    setDialog(null);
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

  const inlineFileForm = (
    <form className="new-file-form inline-create" onSubmit={createFile} onBlur={cancelOnOutsideFocus}>
      <input
        autoFocus
        value={newFileName.trimStart()}
        onChange={(event) => setNewFileName(event.target.value)}
        placeholder="Nome do arquivo"
        aria-label="Nome do novo arquivo"
      />
      <button type="submit">Criar</button>
    </form>
  );
  const inlineFolderForm = (
    <form className="new-file-form inline-create" onSubmit={createFolder} onBlur={cancelOnOutsideFocus}>
      <input
        autoFocus
        value={newFolderName.trimStart()}
        onChange={(event) => setNewFolderName(event.target.value)}
        placeholder="Nome da pasta"
        aria-label="Nome da nova pasta"
      />
      <button type="submit">Criar</button>
    </form>
  );

  return (
    <main
      className={cn("min-h-screen overflow-hidden bg-background text-foreground", lightMode && "light-editor")}
      onClick={closeContextMenu}
    >
      <header className="relative flex h-18 items-center gap-6 border-b border-border bg-background px-6">
        <Link className="inline-flex h-10 shrink-0 items-center text-current" to="/" aria-label="DiamoMD, Home">
          <DiamomdLockup height={32} />
        </Link>
        <div
          className="flex min-w-0 items-center gap-3 overflow-hidden text-2xl font-light whitespace-nowrap text-muted-foreground italic"
          aria-label={`Caminho da nota ${notePath}`}>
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
          <div className="flex w-11 flex-col gap-3 rounded-l-xl border-r border-border bg-background p-1.5">
            <button
              className={activePanel === "explorer" ? "panel-action active" : "panel-action"}
              onClick={() => setActivePanel("explorer")}
              aria-label="Explorador"
            >
              <Files />
            </button>
            <button
              className={activePanel === "search" ? "panel-action active" : "panel-action"}
              onClick={() => setActivePanel("search")}
              aria-label="Buscar"
            >
              <Search />
            </button>
            <span className="flex-1" />
            <button
              className={settingsOpen ? "panel-action active" : "panel-action"}
              onClick={() => setSettingsOpen(true)}
              aria-label="Configurações"
            >
              <Settings />
            </button>
          </div>
          <div
            className="side-content"
            data-panel={activePanel}
            data-selected-file={selectedFile}
            onContextMenu={(event) => openContextMenu(event, { kind: "root", name: "" })}
          >
            <strong>{activePanel === "explorer" ? "Explorer" : "Search"}</strong>
            {activePanel === "explorer" ? (
              <div className="file-tree" onContextMenu={(event) => openContextMenu(event, { kind: "root", name: "" })}>
                {files.map((file) => {
                  const target = { kind: "file" as const, name: file };
                  return editingTarget?.kind === "file" && editingTarget.name === file && !editingTarget.folderName ? (
                    <input
                      key={file}
                      className="inline-rename"
                      autoFocus
                      value={editingValue}
                      onChange={(event) => setEditingValue(event.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(event) => event.key === "Enter" && commitRename()}
                    />
                  ) : (
                    <button
                      key={file}
                      className={`file-item${selectedFile === file ? " selected" : ""}`}
                      onContextMenu={(event) => openContextMenu(event, target)}
                      onClick={() => openFile(file)}
                    >
                      {file}
                    </button>
                  );
                })}
                {!creatingFileFolder && newFileName !== "" && inlineFileForm}
                {folders.map((folder) => {
                  const folderTarget = { kind: "folder" as const, name: folder.name };
                  return (
                    <div className="folder-tree" key={folder.name}>
                      {editingTarget?.kind === "folder" && editingTarget.name === folder.name ? (
                        <input
                          className="inline-rename folder-rename"
                          autoFocus
                          value={editingValue}
                          onChange={(event) => setEditingValue(event.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(event) => event.key === "Enter" && commitRename()}
                        />
                      ) : (
                        <button
                          className="folder-item"
                          onContextMenu={(event) => openContextMenu(event, folderTarget)}
                          onClick={() =>
                            setOpenFolders((current) =>
                              current.includes(folder.name)
                                ? current.filter((name) => name !== folder.name)
                                : [...current, folder.name],
                            )
                          }
                        >
                          <span>{openFolders.includes(folder.name) ? "⌄" : "›"}</span>
                          <span className="folder-icon" aria-hidden="true" />
                          {folder.name}
                        </button>
                      )}
                      {openFolders.includes(folder.name) && (
                        <div className="folder-files">
                          {folder.files.map((file) => {
                            const target = { kind: "file" as const, name: file, folderName: folder.name };
                            return editingTarget?.folderName === folder.name && editingTarget.name === file ? (
                              <input
                                key={file}
                                className="inline-rename"
                                autoFocus
                                value={editingValue}
                                onChange={(event) => setEditingValue(event.target.value)}
                                onBlur={commitRename}
                                onKeyDown={(event) => event.key === "Enter" && commitRename()}
                              />
                            ) : (
                              <button
                                key={file}
                                className={`file-item nested${selectedFile === `${folder.name}/${file}` ? " selected" : ""}`}
                                onContextMenu={(event) => openContextMenu(event, target)}
                                onClick={() => openFile(file, folder.name)}
                              >
                                {file}
                              </button>
                            );
                          })}
                          {creatingFileFolder === folder.name && newFileName !== "" && inlineFileForm}
                          {folder.files.length === 0 && !creatingFileFolder && (
                            <span className="empty-folder">Empty folder</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                {newFolderName !== "" && inlineFolderForm}
              </div>
            ) : (
              <div className="search-panel">
                <input
                  className="search-input"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search files"
                />
                {searchQuery.trim() && (
                  <div className="search-results">
                    {files
                      .filter((file) => file.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((file) => (
                        <button key={file} className="file-item" onClick={() => openFile(file)}>
                          {file}
                        </button>
                      ))}
                    {folders.flatMap((folder) =>
                      folder.files
                        .filter((file) => file.toLowerCase().includes(searchQuery.toLowerCase()))
                        .map((file) => (
                          <button
                            key={`${folder.name}/${file}`}
                            className="file-item"
                            onClick={() => openFile(file, folder.name)}
                          >
                            {folder.name} / {file}
                          </button>
                        )),
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          {contextMenu && (
            <div
              className="context-menu"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              onMouseDown={(event) => event.stopPropagation()}
              onContextMenu={(event) => event.preventDefault()}
            >
              {contextMenu.target.kind === "file" && (
                <button onClick={() => openFile(contextMenu.target.name, contextMenu.target.folderName, true)}>
                  Open in tab
                </button>
              )}
              <button
                onClick={() => createFileIn(contextMenu.target.kind === "folder" ? contextMenu.target.name : undefined)}
              >
                New file
              </button>
              <button onClick={createFolderFromMenu}>New folder</button>
              {contextMenu.target.kind !== "root" && (
                <button onClick={() => renameTarget(contextMenu.target)}>Rename</button>
              )}
              {contextMenu.target.kind !== "root" && (
                <button className="danger" onClick={() => deleteTarget(contextMenu.target)}>
                  Delete
                </button>
              )}
            </div>
          )}
          {dialog && (
            <div className="dialog-backdrop" onClick={() => setDialog(null)}>
              <section className="site-dialog" onClick={(event) => event.stopPropagation()}>
                {dialog.kind === "delete" ? (
                  <>
                    <h2>Excluir {dialog.target?.kind === "folder" ? "pasta" : "arquivo"}?</h2>
                    <p>Esta ação não poderá ser desfeita.</p>
                    <div className="dialog-actions">
                      <button onClick={() => setDialog(null)}>Cancelar</button>
                      <button className="danger" onClick={confirmDelete}>
                        Excluir
                      </button>
                    </div>
                  </>
                ) : (
                  <form onSubmit={submitDialog}>
                    <h2>{dialog.kind === "create-folder" ? "Nova pasta" : "Novo arquivo"}</h2>
                    <p>Digite um nome para continuar.</p>
                    <input
                      autoFocus
                      value={dialog.value}
                      onChange={(event) => setDialog({ ...dialog, value: event.target.value })}
                      placeholder={dialog.kind === "create-folder" ? "Nome da pasta" : "Nome do arquivo"}
                    />
                    <div className="dialog-actions">
                      <button type="button" onClick={() => setDialog(null)}>
                        Cancelar
                      </button>
                      <button type="submit">Criar</button>
                    </div>
                  </form>
                )}
              </section>
            </div>
          )}
        </aside>
        <section
          className="relative flex h-full max-h-[982px] w-[calc(100%-355px)] min-w-0 flex-col items-stretch justify-center overflow-hidden p-1 [scrollbar-width:none] max-[900px]:w-[calc(100%-230px)] [&::-webkit-scrollbar]:hidden"
          aria-label="Editor markdown"
        >
          {openTabs.length > 0 && (
            <div className="editor-tabs">
              {openTabs.map((tab) => (
                <div
                  className={activeTab === tab ? "editor-tab active" : "editor-tab"}
                  key={tab}
                  onClick={() => selectTab(tab)}
                >
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      selectTab(tab);
                    }}
                  >
                    {tab.split("/").pop()}
                  </button>
                  <button
                    className="tab-close"
                    onClick={(event) => {
                      event.stopPropagation();
                      closeTab(tab);
                    }}
                    aria-label={`Fechar ${tab}`}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          {activeTab && (
            <div className="markdown-editor">
              <textarea
                value={markdown}
                onChange={(event) => {
                  setMarkdown(event.target.value);
                  setTabContents((current) => ({ ...current, [activeTab]: event.target.value }));
                }}
                aria-label="Conteúdo Markdown"
                placeholder="Comece a escrever em Markdown..."
                spellCheck="false"
              />
            </div>
          )}
          <article className="markdown-preview">
            {preview.map((line, index) =>
              line.startsWith("# ") ? (
                <h1 key={index}>{line.slice(2)}</h1>
              ) : line ? (
                <p key={index}>{line}</p>
              ) : (
                <div className="preview-space" key={index} />
              ),
            )}
          </article>
        </section>
      </div>
      {settingsOpen && (
        <div className="settings-modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <section className="settings-modal" onClick={(event) => event.stopPropagation()}>
            <header>
              <div>
                <h2>Settings</h2>
                <p>Customize your DiamoMD workspace.</p>
              </div>
              <button
                className="settings-close"
                onClick={() => setSettingsOpen(false)}
                aria-label="Fechar configurações"
              >
                ×
              </button>
            </header>
            <div className="settings-modal-body">
              <nav className="settings-categories">
                <button
                  className={settingsCategory === "appearance" ? "active" : ""}
                  onClick={() => setSettingsCategory("appearance")}
                >
                  Appearance
                </button>
                <button
                  className={settingsCategory === "editor" ? "active" : ""}
                  onClick={() => setSettingsCategory("editor")}
                >
                  Editor
                </button>
                <button
                  className={settingsCategory === "about" ? "active" : ""}
                  onClick={() => setSettingsCategory("about")}
                >
                  About
                </button>
              </nav>
              <div className="settings-content">
                {settingsCategory === "appearance" && (
                  <>
                    <h3>Appearance</h3>
                    <p>Choose how DiamoMD looks while you write.</p>
                    <label>Theme</label>
                    <div className="theme-options">
                      <button
                        className={theme === "dark" ? "theme-option active" : "theme-option"}
                        onClick={() => setTheme("dark")}
                      >
                        Dark
                      </button>
                      <button
                        className={theme === "light" ? "theme-option active" : "theme-option"}
                        onClick={() => setTheme("light")}
                      >
                        Light
                      </button>
                      <button
                        className={theme === "system" ? "theme-option active" : "theme-option"}
                        onClick={() => setTheme("system")}
                      >
                        System
                      </button>
                    </div>
                  </>
                )}
                {settingsCategory === "editor" && (
                  <>
                    <h3>Editor</h3>
                    <p>Writing preferences will be available here.</p>
                  </>
                )}
                {settingsCategory === "about" && (
                  <>
                    <h3>About DiamoMD</h3>
                    <p>An inline Markdown editor for simple, shareable notes.</p>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
export default EditorPage;