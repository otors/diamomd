import { useState } from "react";
import type { FormEvent } from "react";

const iconUrl = "/diamo-icon.svg";
const themeIconUrl = "/theme-icon.svg";
const themeLightIconUrl = "/theme-light-icon.svg";
const githubIconUrl = "/github-icon.png";

function NavButton({ children, href = "#" }: { children: string; href?: string }) {
  return (
    <a className="nav-button" href={href}>
      {children}
    </a>
  );
}

function HomePage({
  onOpenNote,
  onOpenAuth,
  lightMode,
  onToggleTheme,
}: {
  onOpenNote: (name: string) => void;
  onOpenAuth: (mode: "signin" | "signup") => void;
  lightMode: boolean;
  onToggleTheme: () => void;
}) {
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
          <a className="brand" href="/" aria-label="DiamoMD home">
            <img src={iconUrl} alt="" />
            <span>DiamoMD</span>
          </a>
          <NavButton>Ecossistema</NavButton>
          <NavButton>Plugin Obsidian</NavButton>
          <NavButton href="/help">Ajuda</NavButton>
          <span className="nav-spacer" />
          <a
            className="github-link"
            href="https://github.com/otors/diamomd"
            target="_blank"
            rel="noreferrer"
            aria-label="DiamoMD on GitHub"
          >
            <img src={githubIconUrl} alt="" />
          </a>
          <button className="theme-switch" type="button" onClick={onToggleTheme} aria-label="Alternar tema">
            <img src={lightMode ? themeIconUrl : themeLightIconUrl} alt="" />
          </button>
          <NavButton href="/community">Comunidade</NavButton>
          <button className="auth-nav-button" type="button" onClick={() => onOpenAuth("signin")}>
            Sign in
          </button>
          <button className="auth-nav-button primary" type="button" onClick={() => onOpenAuth("signup")}>
            Sign up
          </button>
        </nav>
      </header>
      <section className="hero" aria-labelledby="page-title">
        <h1 id="page-title">DiamoMD</h1>
        <p className="tagline">Inline markdown editor, online</p>
        <form className="note-form" onSubmit={openNote}>
          <span className="note-prefix">diamo.md/a/</span>
          <input
            aria-label="Nome da nota"
            value={noteName}
            onChange={(event) => setNoteName(event.target.value)}
            placeholder="your-secret-gem"
            spellCheck="false"
          />
          <button type="submit">Go</button>
        </form>
        <p className="note-label">Create a public note</p>
      </section>
    </main>
  );
}
export default HomePage;
