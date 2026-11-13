import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Annotation, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

// Marca as mudanças que vieram de fora (troca de aba), para não dispará-las de volta em `onChange`.
const external = Annotation.define<boolean>();

// As cores vêm de variáveis CSS (`--md-*`, definidas em globals.css para claro e escuro),
// então o tema muda sozinho sem precisar reconfigurar o editor.
const highlightStyle = HighlightStyle.define([
  { tag: t.heading1, color: "var(--md-heading)", fontWeight: "700", fontSize: "1.6em" },
  { tag: t.heading2, color: "var(--md-heading)", fontWeight: "700", fontSize: "1.4em" },
  { tag: t.heading3, color: "var(--md-heading)", fontWeight: "700", fontSize: "1.2em" },
  { tag: [t.heading4, t.heading5, t.heading6], color: "var(--md-heading)", fontWeight: "700" },
  { tag: t.strong, color: "var(--md-strong)", fontWeight: "700" },
  { tag: t.emphasis, color: "var(--md-em)", fontStyle: "italic" },
  { tag: t.strikethrough, color: "var(--md-muted)", textDecoration: "line-through" },
  { tag: t.link, color: "var(--md-link)" },
  { tag: t.url, color: "var(--md-link)", textDecoration: "underline" },
  { tag: t.quote, color: "var(--muted-foreground)" },
  { tag: t.monospace, color: "var(--md-code)", fontFamily: "var(--font-mono, ui-monospace, monospace)" },
  // Símbolos do Markdown (#, **, >, -, ```, ---) ficam discretos.
  { tag: [t.processingInstruction, t.contentSeparator, t.list], color: "var(--md-mark)" },
  // Linguagens dentro de blocos de código.
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: "var(--md-strong)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--md-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--md-code)" },
  { tag: [t.comment, t.meta], color: "var(--md-muted)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.propertyName, t.labelName], color: "var(--md-link)" },
  { tag: [t.typeName, t.className, t.tagName], color: "var(--md-heading)" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--foreground)", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    overflowY: "scroll",
    fontFamily: "inherit",
    fontSize: "1.125rem",
    lineHeight: "1.8",
    letterSpacing: "0.01em",
    scrollbarWidth: "thin",
    scrollbarColor: "var(--border) transparent",
  },
  ".cm-content": { minHeight: "100%", padding: "3.25rem 4.5rem 10rem", caretColor: "var(--primary)" },
  ".cm-line": { padding: "0" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--primary)" },
  ".cm-placeholder": { color: "var(--muted-foreground)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    background: "color-mix(in oklab, var(--primary) 25%, transparent)",
  },
});

export function MarkdownEditor({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Cria o editor uma única vez; o texto inicial é o `value` do primeiro render.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          drawSelection(),
          keymap.of([...historyKeymap, ...defaultKeymap, indentWithTab]),
          // `markdownLanguage` = Markdown com GFM (tabelas, tarefas, riscado); `codeLanguages` colore os blocos ```lang.
          markdown({ base: markdownLanguage, codeLanguages: languages }),
          syntaxHighlighting(highlightStyle),
          placeholder("Comece a escrever em Markdown..."),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": "Conteúdo Markdown", spellcheck: "false" }),
          theme,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((tr) => tr.annotation(external))) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
        ],
      }),
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `value` só vale para o estado inicial
  }, []);

  // Se o texto mudou por fora (ex.: trocou de aba), atualiza o documento sem mexer em nada quando já é igual.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || view.state.doc.toString() === value) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: external.of(true),
    });
  }, [value]);

  return (
    <div className={cn("relative", className)}>
      <div ref={hostRef} className="absolute inset-0" />
    </div>
  );
}
