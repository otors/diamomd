import { Fragment, type ReactNode } from "react";

// O destaque é só de COR (e riscado/sublinhado): peso, tamanho ou itálico mudariam a largura
// das letras e a camada colorida deixaria de alinhar com o texto do <textarea>.
const style = {
  heading: "text-sky-700 dark:text-sky-300",
  mark: "text-slate-400 dark:text-slate-500",
  quote: "text-muted-foreground",
  link: "text-blue-600 dark:text-blue-400",
  url: "text-blue-600 underline dark:text-blue-400",
  code: "text-amber-700 dark:text-amber-300",
  strong: "text-violet-700 dark:text-violet-300",
  em: "text-pink-600 dark:text-pink-400",
  strike: "text-muted-foreground line-through",
};

// Ordem importa: código, negrito, riscado, itálico, links/imagens.
const INLINE =
  /`[^`]+`|\*\*[^*\s](?:[^*]*[^*\s])?\*\*|__[^_\s](?:[^_]*[^_\s])?__|~~[^~\s](?:[^~]*[^~\s])?~~|\*[^*\s](?:[^*]*[^*\s])?\*|(?<!\w)_[^_\s](?:[^_]*[^_\s])?_(?!\w)|!?\[[^\]]*\]\([^)\s]*(?:\s[^)]*)?\)/g;

const LINK = /^(!?\[)([^\]]*)(\]\()([^)]*)(\))$/;

function wrapped(text: string, markerLength: number, className: string, key: number): ReactNode {
  return (
    <Fragment key={key}>
      <span className={style.mark}>{text.slice(0, markerLength)}</span>
      <span className={className}>{text.slice(markerLength, text.length - markerLength)}</span>
      <span className={style.mark}>{text.slice(text.length - markerLength)}</span>
    </Fragment>
  );
}

function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;

  for (const match of text.matchAll(INLINE)) {
    const token = match[0];
    const start = match.index;
    if (start > last) nodes.push(text.slice(last, start));

    if (token.startsWith("`")) {
      nodes.push(
        <span key={key++} className={style.code}>
          {token}
        </span>,
      );
    } else if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(wrapped(token, 2, style.strong, key++));
    } else if (token.startsWith("~~")) {
      nodes.push(wrapped(token, 2, style.strike, key++));
    } else if (token.startsWith("*") || token.startsWith("_")) {
      nodes.push(wrapped(token, 1, style.em, key++));
    } else {
      const link = token.match(LINK);
      if (link) {
        nodes.push(
          <Fragment key={key++}>
            <span className={style.mark}>{link[1]}</span>
            <span className={style.link}>{link[2]}</span>
            <span className={style.mark}>{link[3]}</span>
            <span className={style.url}>{link[4]}</span>
            <span className={style.mark}>{link[5]}</span>
          </Fragment>,
        );
      } else nodes.push(token);
    }
    last = start + token.length;
  }

  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function block(line: string): ReactNode {
  let m: RegExpMatchArray | null;

  if ((m = line.match(/^(\s{0,3}#{1,6}\s+)(.*)$/))) {
    return (
      <>
        <span className={style.mark}>{m[1]}</span>
        <span className={style.heading}>{m[2]}</span>
      </>
    );
  }
  if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) return <span className={style.mark}>{line}</span>;
  if ((m = line.match(/^(\s{0,3}>+\s?)(.*)$/))) {
    return (
      <>
        <span className={style.mark}>{m[1]}</span>
        <span className={style.quote}>{inline(m[2])}</span>
      </>
    );
  }
  if ((m = line.match(/^(\s*)((?:[-*+]|\d{1,9}[.)])\s+)(\[[ xX]\]\s+)?(.*)$/))) {
    return (
      <>
        {m[1]}
        <span className={style.mark}>{m[2]}</span>
        {m[3] && <span className={style.mark}>{m[3]}</span>}
        {inline(m[4])}
      </>
    );
  }
  if (/^[\s|:-]+$/.test(line) && line.includes("|") && line.includes("-")) {
    return <span className={style.mark}>{line}</span>;
  }
  if (/^\s*\|.*\|\s*$/.test(line)) {
    return line.split("|").map((cell, index) => (
      <Fragment key={index}>
        {index > 0 && <span className={style.mark}>|</span>}
        {inline(cell)}
      </Fragment>
    ));
  }
  return inline(line);
}

// Devolve exatamente os mesmos caracteres de `source`, só embrulhados em <span> com cor.
export function highlightMarkdown(source: string): ReactNode[] {
  const lines = source.split("\n");
  let fence: string | null = null;

  return lines.map((line, index) => {
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    let content: ReactNode;

    if (fence) {
      const closes = fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length;
      if (closes && /^\s*(`{3,}|~{3,})\s*$/.test(line)) {
        fence = null;
        content = <span className={style.mark}>{line}</span>;
      } else content = <span className={style.code}>{line}</span>;
    } else if (fenceMatch) {
      fence = fenceMatch[1];
      content = <span className={style.mark}>{line}</span>;
    } else content = block(line);

    return (
      <Fragment key={index}>
        {content}
        {index < lines.length - 1 && "\n"}
      </Fragment>
    );
  });
}