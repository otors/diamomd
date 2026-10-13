import { useState } from "react";
import type { FormEvent } from "react";

const iconUrl = "/diamo-icon.svg";
const themeIconUrl = "/theme-icon.svg";
const githubIconUrl = "/github-icon.png";

function NavButton({ children, href = "#" }: { children: string; href?: string }) {
  return <a className="nav-button" href={href}>{children}</a>;
}

function App() {
  const [noteName, setNoteName] = useState("");
  const [lightMode, setLightMode] = useState(false);

  function openNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = noteName.trim().replace(/\s+/g, "-");
    if (name) window.history.pushState({}, "", `/a/${encodeURIComponent(name)}`);
  }

  return (
    <main className={lightMode ? "app light" : "app"}>
      <header className="site-header">
        <nav className="nav-container" aria-label="Primary navigation">
          <a className="brand" href="/" aria-label="DiamoMD home"><img src={iconUrl} alt="" /><span>DiamoMD</span></a>
          <NavButton>Ecossistema</NavButton>
          <NavButton>Plugin Obsidian</NavButton>
          <NavButton href="/help">Ajuda</NavButton>
          <span className="nav-spacer" />
          <a className="github-link" href="https://github.com/otors/diamomd" target="_blank" rel="noreferrer" aria-label="DiamoMD on GitHub"><img src={githubIconUrl} alt="" /></a>
          <button className="theme-switch" type="button" onClick={() => setLightMode((value) => !value)} aria-label="Alternar tema"><img src={themeIconUrl} alt="" /></button>
          <NavButton href="/community">Comunidade</NavButton>
          <NavButton href="/account">Conta</NavButton>
        </nav>
      </header>

      <section className="hero" aria-labelledby="page-title">
        <h1 id="page-title">DiamoMD</h1>
        <p className="tagline">Inline markdown editor, online</p>
        <form className="note-form" onSubmit={openNote}>
          <span className="note-prefix">diamo.md/a/</span>
          <input aria-label="Nome da nota" value={noteName} onChange={(event) => setNoteName(event.target.value)} placeholder="your-secret-gem" spellCheck="false" />
          <button type="submit">Go</button>
        </form>
        <p className="note-label">Create a public note</p>
      </section>
    </main>
  );
}

export default App;
