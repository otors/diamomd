import { useEffect, useMemo, useState } from "react";
import type { FocusEvent, FormEvent, MouseEvent } from "react";

const iconUrl = "/diamo-icon.svg";
const editorIconUrl = "/editor-icon.svg";
const themeIconUrl = "/theme-icon.svg";
const themeLightIconUrl = "/theme-light-icon.svg";
const githubIconUrl = "/github-icon.png";
const explorerIconUrl = "/explorer-icon.svg";
const searchIconUrl = "/search-icon.svg";
const settingsIconUrl = "/settings-icon.svg";
const onlineStatusUrl = "/online-status.svg";

type Folder = { name: string; files: string[] };
type ContextTarget = { kind: "root" | "file" | "folder"; name: string; folderName?: string };
type Dialog = { kind: "create-file" | "create-folder" | "delete"; target?: ContextTarget; folderName?: string; value: string };

function NavButton({ children, href = "#" }: { children: string; href?: string }) {
  return <a className="nav-button" href={href}>{children}</a>;
}

function HomePage({ onOpenNote, onOpenAuth, lightMode, onToggleTheme }: { onOpenNote: (name: string) => void; onOpenAuth: (mode: "signin" | "signup") => void; lightMode: boolean; onToggleTheme: () => void }) {
  const [noteName, setNoteName] = useState("");

  function openNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = noteName.trim().replace(/\s+/g, "-");
    if (name) onOpenNote(name);
  }

  return (
    <main className={lightMode ? "app light" : "app"}>
      <header className="site-header">
        <nav className="nav-container" aria-label="Primary navigation">
          <a className="brand" href="/" aria-label="DiamoMD home"><img src={iconUrl} alt="" /><span>DiamoMD</span></a>
          <NavButton>Ecossistema</NavButton><NavButton>Plugin Obsidian</NavButton><NavButton href="/help">Ajuda</NavButton>
          <span className="nav-spacer" />
          <a className="github-link" href="https://github.com/otors/diamomd" target="_blank" rel="noreferrer" aria-label="DiamoMD on GitHub"><img src={githubIconUrl} alt="" /></a>
          <button className="theme-switch" type="button" onClick={onToggleTheme} aria-label="Alternar tema"><img src={lightMode ? themeIconUrl : themeLightIconUrl} alt="" /></button>
          <NavButton href="/community">Comunidade</NavButton>
          <button className="auth-nav-button" type="button" onClick={() => onOpenAuth("signin")}>Sign in</button>
          <button className="auth-nav-button primary" type="button" onClick={() => onOpenAuth("signup")}>Sign up</button>
        </nav>
      </header>
      <section className="hero" aria-labelledby="page-title">
        <h1 id="page-title">DiamoMD</h1><p className="tagline">Inline markdown editor, online</p>
        <form className="note-form" onSubmit={openNote}><span className="note-prefix">diamo.md/a/</span><input aria-label="Nome da nota" value={noteName} onChange={(event) => setNoteName(event.target.value)} placeholder="your-secret-gem" spellCheck="false" /><button type="submit">Go</button></form>
        <p className="note-label">Create a public note</p>
      </section>
    </main>
  );
}

function AuthPage({ mode, onSwitch, onHome, lightMode }: { mode: "signin" | "signup"; onSwitch: (mode: "signin" | "signup") => void; onHome: () => void; lightMode: boolean }) {
  const isSignUp = mode === "signup";
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const validUsername = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(username);
  const validPassword = password.length >= 8 && /[!@#$+_]/.test(password) && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (isSignUp && !username.trim()) return setFormError("Digite um nome de usuário.");
    if (isSignUp && !validUsername) return setFormError("O nome de usuário não atende às regras exigidas.");
    if (!email.trim()) return setFormError(isSignUp ? "Digite seu e-mail." : "Digite seu usuário ou e-mail.");
    if (isSignUp && !/^\S+@\S+\.\S+$/.test(email)) return setFormError("Digite um e-mail válido.");
    if (!password) return setFormError("Digite sua senha.");
    setFormError("");
  }

  return (
    <main className={lightMode ? "auth-page light-auth" : "auth-page"}>
      <section className={`auth-card${isSignUp ? " signup" : ""}`}>
        <button className="auth-logo" type="button" onClick={onHome} aria-label="DiamoMD home"><span aria-hidden="true" /></button>
        <h1>{isSignUp ? "Create your DiamoMD account" : "Sign in to DiamoMD"}</h1>
        <form className="auth-form" onSubmit={submit} noValidate>
          {isSignUp && <label><span>Username</span><input value={username} onChange={(event) => { setUsername(event.target.value); setFormError(""); }} autoComplete="username" /><small className="auth-field-hint">O nome de usuário pode conter apenas caracteres alfanuméricos ou hifens simples, e não pode começar nem terminar com um hífen.</small>{submitted && username && !validUsername && <small className="auth-field-error">Use apenas letras, números e hifens simples.</small>}</label>}
          <label><span>{isSignUp ? "Email" : "Username or email address"}</span><input type={isSignUp ? "email" : "text"} value={email} onChange={(event) => { setEmail(event.target.value); setFormError(""); }} autoComplete={isSignUp ? "email" : "username"} /></label>
          <label><span>Password</span><div className="auth-password"><input type="password" value={password} onChange={(event) => { setPassword(event.target.value); setFormError(""); }} autoComplete={isSignUp ? "new-password" : "current-password"} />{!isSignUp && <button type="button" className="forgot-link">Forgot password?</button>}</div>{isSignUp && <><small className="auth-field-hint">A senha deve ter pelo menos 15 caracteres OU pelo menos 8 caracteres, incluindo um número e uma letra minúscula.</small>{submitted && password && !validPassword && <ul className="password-rules"><li>8 ou mais caracteres</li><li>1 caractere especial (@, #, +, _)</li><li>1 letra maiúscula</li><li>1 letra minúscula</li><li>1 número</li></ul>}</>}</label>
          {formError && <p className="auth-form-error" role="alert">{formError}</p>}
          <button className="auth-submit" type="submit">{isSignUp ? "Sign up" : "Sign in"}</button>
        </form>
        <div className="auth-divider"><span>or</span></div>
        <div className="social-login"><button type="button"><svg className="google-mark" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.35 10.1h-9.18v3.96h5.26c-.23 1.27-.93 2.34-1.98 3.07v2.51h3.2c1.87-1.72 2.95-4.26 2.95-7.24 0-.69-.06-1.35-.25-2.3Z" /><path fill="#34A853" d="M12.17 21.7c2.67 0 4.91-.88 6.55-2.38l-3.2-2.51c-.89.6-2.02.96-3.35.96-2.58 0-4.77-1.74-5.55-4.08H3.32v2.59a9.9 9.9 0 0 0 8.85 5.42Z" /><path fill="#FBBC05" d="M6.62 12.73a5.95 5.95 0 0 1 0-3.46V6.68H3.32a9.9 9.9 0 0 0 0 8.64l3.3-2.59Z" /><path fill="#EA4335" d="M12.17 5.19c1.46 0 2.77.5 3.8 1.49l2.85-2.85C17.08 2.27 14.84 1.3 12.17 1.3a9.9 9.9 0 0 0-8.85 5.38l3.3 2.59c.78-2.34 2.97-4.08 5.55-4.08Z" /></svg>Google</button><button type="button"><img src={githubIconUrl} alt="" />Github</button></div>
        <p className="auth-switch">{isSignUp ? "Already have an account?" : "Don’t have an account?"} <button type="button" onClick={() => onSwitch(isSignUp ? "signin" : "signup")}>{isSignUp ? "Sign in" : "Create an account"}</button></p>
      </section>
    </main>
  );
}

function EditorPage({ noteName, onHome, lightMode, onThemeChange }: { noteName: string; onHome: () => void; lightMode: boolean; onThemeChange: (value: boolean) => void }) {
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

  function openFile(file: string, folderName?: string, addToTabs = false) {
    const tabName = folderName ? `${folderName}/${file}` : file;
    const content = folderName ? `# ${file.replace(".md", "")}\n\nWrite your markdown here.` : file === "Welcome.md" ? "# Testing write\n\nTest No Bold" : "# Getting started\n\nWrite your markdown here.";
    setMarkdown(content);
    setTabContents((current) => current[tabName] ? current : { ...current, [tabName]: content });
    setSelectedFile(tabName);
    setActiveTab(tabName);
    setOpenTabs((current) => {
      if (current.includes(tabName)) return current;
      if (addToTabs) return [...current, tabName];
      if (current.length === 0) return [tabName];
      return current.map((tab) => tab === activeTab ? tabName : tab);
    });
    if (folderName) setOpenFolders((current) => current.includes(folderName) ? current : [...current, folderName]);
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
    setContextMenu({ x: Math.min(event.clientX, window.innerWidth - 210), y: Math.min(event.clientY, window.innerHeight - 180), target });
  }

  function closeContextMenu() { setContextMenu(null); }

  function createFileIn(folderName?: string) {
    setCreatingFileFolder(folderName);
    if (folderName) setOpenFolders((current) => current.includes(folderName) ? current : [...current, folderName]);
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
      setFolders((current) => current.map((folder) => folder.name === target.name ? { ...folder, name } : folder));
      setOpenFolders((current) => current.map((folderName) => folderName === target.name ? name : folderName));
    } else if (target.folderName) setFolders((current) => current.map((folder) => folder.name === target.folderName ? { ...folder, files: folder.files.map((file) => file === target.name ? name : file) } : folder));
    else setFiles((current) => current.map((file) => file === target.name ? name : file));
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
    else if (target.folderName) setFolders((current) => current.map((folder) => folder.name === target.folderName ? { ...folder, files: folder.files.filter((file) => file !== target.name) } : folder));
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
        setFolders((current) => current.map((folder) => folder.name === dialog.folderName ? { ...folder, files: [...folder.files, fileName] } : folder));
        setOpenFolders((current) => current.includes(dialog.folderName!) ? current : [...current, dialog.folderName!]);
      } else setFiles((current) => [...current, fileName]);
    }
    setDialog(null);
  }

  function createFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFileName.trim();
    if (!name) return;
    const fileName = name.endsWith(".md") ? name : `${name}.md`;
    if (creatingFileFolder) setFolders((current) => current.map((folder) => folder.name === creatingFileFolder ? { ...folder, files: [...folder.files, fileName] } : folder));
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

  const inlineFileForm = <form className="new-file-form inline-create" onSubmit={createFile} onBlur={cancelOnOutsideFocus}><input autoFocus value={newFileName.trimStart()} onChange={(event) => setNewFileName(event.target.value)} placeholder="Nome do arquivo" aria-label="Nome do novo arquivo" /><button type="submit">Criar</button></form>;
  const inlineFolderForm = <form className="new-file-form inline-create" onSubmit={createFolder} onBlur={cancelOnOutsideFocus}><input autoFocus value={newFolderName.trimStart()} onChange={(event) => setNewFolderName(event.target.value)} placeholder="Nome da pasta" aria-label="Nome da nova pasta" /><button type="submit">Criar</button></form>;

  return (
    <main className={lightMode ? "editor-app light-editor" : "editor-app"} onClick={closeContextMenu}>
      <header className="editor-header">
        <a className="editor-brand" href="/" onClick={(event) => { event.preventDefault(); onHome(); }}><img src={editorIconUrl} alt="" /><span>DiamoMD</span></a>
        <div className="path-container" aria-label={`Caminho da nota ${noteName}`}><span>/</span><span>a</span><span>/</span><em>{noteName}</em></div>
        <div className="online-status"><img src={onlineStatusUrl} alt="" /><img className="status-diamond" src="/editor-diamond.png" alt="" /><span>Gem online</span></div>
      </header>
      <div className="editor-main">
        <aside className="side-panel">
          <div className="side-actions">
            <button className={activePanel === "explorer" ? "panel-action active" : "panel-action"} onClick={() => setActivePanel("explorer")} aria-label="Explorador"><img src={explorerIconUrl} alt="" /></button>
            <button className={activePanel === "search" ? "panel-action active" : "panel-action"} onClick={() => setActivePanel("search")} aria-label="Buscar"><img src={searchIconUrl} alt="" /></button>
            <span className="side-fill" />
            <button className={settingsOpen ? "panel-action active" : "panel-action"} onClick={() => setSettingsOpen(true)} aria-label="Configurações"><img src={settingsIconUrl} alt="" /></button>
          </div>
          <div className="side-content" data-panel={activePanel} data-selected-file={selectedFile} onContextMenu={(event) => openContextMenu(event, { kind: "root", name: "" })}>
            <strong>{activePanel === "explorer" ? "Explorer" : "Search"}</strong>
            {activePanel === "explorer" ? <div className="file-tree" onContextMenu={(event) => openContextMenu(event, { kind: "root", name: "" })}>{files.map((file) => { const target = { kind: "file" as const, name: file }; return editingTarget?.kind === "file" && editingTarget.name === file && !editingTarget.folderName ? <input key={file} className="inline-rename" autoFocus value={editingValue} onChange={(event) => setEditingValue(event.target.value)} onBlur={commitRename} onKeyDown={(event) => event.key === "Enter" && commitRename()} /> : <button key={file} className={`file-item${selectedFile === file ? " selected" : ""}`} onContextMenu={(event) => openContextMenu(event, target)} onClick={() => openFile(file)}>{file}</button>; })}{!creatingFileFolder && newFileName !== "" && inlineFileForm}{folders.map((folder) => { const folderTarget = { kind: "folder" as const, name: folder.name }; return <div className="folder-tree" key={folder.name}>{editingTarget?.kind === "folder" && editingTarget.name === folder.name ? <input className="inline-rename folder-rename" autoFocus value={editingValue} onChange={(event) => setEditingValue(event.target.value)} onBlur={commitRename} onKeyDown={(event) => event.key === "Enter" && commitRename()} /> : <button className="folder-item" onContextMenu={(event) => openContextMenu(event, folderTarget)} onClick={() => setOpenFolders((current) => current.includes(folder.name) ? current.filter((name) => name !== folder.name) : [...current, folder.name])}><span>{openFolders.includes(folder.name) ? "⌄" : "›"}</span><span className="folder-icon" aria-hidden="true" />{folder.name}</button>}{openFolders.includes(folder.name) && <div className="folder-files">{folder.files.map((file) => { const target = { kind: "file" as const, name: file, folderName: folder.name }; return editingTarget?.folderName === folder.name && editingTarget.name === file ? <input key={file} className="inline-rename" autoFocus value={editingValue} onChange={(event) => setEditingValue(event.target.value)} onBlur={commitRename} onKeyDown={(event) => event.key === "Enter" && commitRename()} /> : <button key={file} className={`file-item nested${selectedFile === `${folder.name}/${file}` ? " selected" : ""}`} onContextMenu={(event) => openContextMenu(event, target)} onClick={() => openFile(file, folder.name)}>{file}</button>; })}{creatingFileFolder === folder.name && newFileName !== "" && inlineFileForm}{folder.files.length === 0 && !creatingFileFolder && <span className="empty-folder">Empty folder</span>}</div>}</div>; })}{newFolderName !== "" && inlineFolderForm}</div> : <div className="search-panel"><input className="search-input" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search files" />{searchQuery.trim() && <div className="search-results">{files.filter((file) => file.toLowerCase().includes(searchQuery.toLowerCase())).map((file) => <button key={file} className="file-item" onClick={() => openFile(file)}>{file}</button>)}{folders.flatMap((folder) => folder.files.filter((file) => file.toLowerCase().includes(searchQuery.toLowerCase())).map((file) => <button key={`${folder.name}/${file}`} className="file-item" onClick={() => openFile(file, folder.name)}>{folder.name} / {file}</button>))}</div>}</div>}
          </div>
          {contextMenu && <div className="context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} onMouseDown={(event) => event.stopPropagation()} onContextMenu={(event) => event.preventDefault()}>
            {contextMenu.target.kind === "file" && <button onClick={() => openFile(contextMenu.target.name, contextMenu.target.folderName, true)}>Open in tab</button>}
            <button onClick={() => createFileIn(contextMenu.target.kind === "folder" ? contextMenu.target.name : undefined)}>New file</button>
            <button onClick={createFolderFromMenu}>New folder</button>
            {contextMenu.target.kind !== "root" && <button onClick={() => renameTarget(contextMenu.target)}>Rename</button>}
            {contextMenu.target.kind !== "root" && <button className="danger" onClick={() => deleteTarget(contextMenu.target)}>Delete</button>}
          </div>}
          {dialog && <div className="dialog-backdrop" onClick={() => setDialog(null)}><section className="site-dialog" onClick={(event) => event.stopPropagation()}>
            {dialog.kind === "delete" ? <><h2>Excluir {dialog.target?.kind === "folder" ? "pasta" : "arquivo"}?</h2><p>Esta ação não poderá ser desfeita.</p><div className="dialog-actions"><button onClick={() => setDialog(null)}>Cancelar</button><button className="danger" onClick={confirmDelete}>Excluir</button></div></> : <form onSubmit={submitDialog}><h2>{dialog.kind === "create-folder" ? "Nova pasta" : "Novo arquivo"}</h2><p>Digite um nome para continuar.</p><input autoFocus value={dialog.value} onChange={(event) => setDialog({ ...dialog, value: event.target.value })} placeholder={dialog.kind === "create-folder" ? "Nome da pasta" : "Nome do arquivo"} /><div className="dialog-actions"><button type="button" onClick={() => setDialog(null)}>Cancelar</button><button type="submit">Criar</button></div></form>}
          </section></div>}
        </aside>
        <section className="editor-container" aria-label="Editor markdown">
          {openTabs.length > 0 && <div className="editor-tabs">{openTabs.map((tab) => <div className={activeTab === tab ? "editor-tab active" : "editor-tab"} key={tab} onClick={() => selectTab(tab)}><button onClick={(event) => { event.stopPropagation(); selectTab(tab); }}>{tab.split("/").pop()}</button><button className="tab-close" onClick={(event) => { event.stopPropagation(); closeTab(tab); }} aria-label={`Fechar ${tab}`}>×</button></div>)}</div>}
          {activeTab && <div className="markdown-editor"><textarea value={markdown} onChange={(event) => { setMarkdown(event.target.value); setTabContents((current) => ({ ...current, [activeTab]: event.target.value })); }} aria-label="Conteúdo Markdown" placeholder="Comece a escrever em Markdown..." spellCheck="false" /></div>}
          <article className="markdown-preview">{preview.map((line, index) => line.startsWith("# ") ? <h1 key={index}>{line.slice(2)}</h1> : line ? <p key={index}>{line}</p> : <div className="preview-space" key={index} />)}</article>
        </section>
      </div>
      {settingsOpen && <div className="settings-modal-backdrop" onClick={() => setSettingsOpen(false)}><section className="settings-modal" onClick={(event) => event.stopPropagation()}><header><div><h2>Settings</h2><p>Customize your DiamoMD workspace.</p></div><button className="settings-close" onClick={() => setSettingsOpen(false)} aria-label="Fechar configurações">×</button></header><div className="settings-modal-body"><nav className="settings-categories"><button className={settingsCategory === "appearance" ? "active" : ""} onClick={() => setSettingsCategory("appearance")}>Appearance</button><button className={settingsCategory === "editor" ? "active" : ""} onClick={() => setSettingsCategory("editor")}>Editor</button><button className={settingsCategory === "about" ? "active" : ""} onClick={() => setSettingsCategory("about")}>About</button></nav><div className="settings-content">{settingsCategory === "appearance" && <><h3>Appearance</h3><p>Choose how DiamoMD looks while you write.</p><label>Theme</label><div className="theme-options"><button className={!lightMode ? "theme-option active" : "theme-option"} onClick={() => onThemeChange(false)}>Dark</button><button className={lightMode ? "theme-option active" : "theme-option"} onClick={() => onThemeChange(true)}>Light</button></div></>}{settingsCategory === "editor" && <><h3>Editor</h3><p>Writing preferences will be available here.</p></>}{settingsCategory === "about" && <><h3>About DiamoMD</h3><p>An inline Markdown editor for simple, shareable notes.</p></>}</div></div></section></div>}
    </main>
  );
}

function App() {
  function getNoteFromPath() {
    const match = window.location.pathname.match(/^\/a\/(.+)$/);
    return match ? decodeURIComponent(match[1]) : null;
  }
  function getAuthFromPath() {
    return window.location.pathname === "/sign-up" ? "signup" : window.location.pathname === "/sign-in" ? "signin" : null;
  }
  const [noteName, setNoteName] = useState<string | null>(getNoteFromPath);
  const [authMode, setAuthMode] = useState<"signin" | "signup" | null>(getAuthFromPath);
  const [lightMode, setLightMode] = useState(() => window.localStorage.getItem("diamo-theme") === "light");
  useEffect(() => {
    function syncRoute() {
      setNoteName(getNoteFromPath());
      setAuthMode(getAuthFromPath());
    }
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, []);
  function updateTheme(value: boolean) {
    setLightMode(value);
    window.localStorage.setItem("diamo-theme", value ? "light" : "dark");
  }
  function openAuth(mode: "signin" | "signup") {
    window.history.pushState({}, "", mode === "signin" ? "/sign-in" : "/sign-up");
    setAuthMode(mode);
  }
  function switchAuth(mode: "signin" | "signup") { openAuth(mode); }
  function openNote(name: string) { window.history.pushState({}, "", `/a/${encodeURIComponent(name)}`); setNoteName(name); }
  if (noteName) return <EditorPage noteName={noteName} lightMode={lightMode} onThemeChange={updateTheme} onHome={() => { window.history.pushState({}, "", "/"); setNoteName(null); }} />;
  if (authMode) return <AuthPage mode={authMode} lightMode={lightMode} onSwitch={switchAuth} onHome={() => { window.history.pushState({}, "", "/"); setAuthMode(null); }} />;
  return <HomePage lightMode={lightMode} onToggleTheme={() => updateTheme(!lightMode)} onOpenNote={openNote} onOpenAuth={openAuth} />;
}

export default App;
