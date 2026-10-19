import { useState } from "react";
import type { FormEvent } from "react";
import { Moon, Sun } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";

const iconUrl = "/diamo-icon.svg";
const githubIconUrl = "/github-icon.png";

function NavButton({ children, href = "#" }: { children: string; href?: string }) {
  return (
    <a className="nav-button" href={href}>
      {children}
    </a>
  );
}

function HomePage() {
  const navigate = useNavigate();
  const [lightMode, setLightMode] = useState(false);
  const [noteName, setNoteName] = useState("");

  function openNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const name = noteName
      .split("/")
      .map((part) => encodeURIComponent(part))
      .join("/");
    if (name) navigate({ to: "/a/$", params: { _splat: name } });
  }

  return (
    <>
      <header className={lightMode ? "app light site-header" : "app site-header"}>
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
          <button
            className="theme-switch"
            type="button"
            onClick={() => setLightMode(!lightMode)}
            aria-label="Alternar tema"
          >
            {lightMode ? <Moon /> : <Sun />}
          </button>
          <NavButton href="/community">Comunidade</NavButton>
          <button className="auth-nav-button" type="button" onClick={() => navigate({ to: "/login" })}>
            Account
          </button>
        </nav>
      </header>
      <main className={lightMode ? "app light" : "app"}>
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
    </>
  );
}
export default HomePage;
