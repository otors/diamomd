import { defaultKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { yCollab } from "y-codemirror.next";
import { useYjsRoom } from "@/app/hooks/use-yjs-room";
import { cn } from "@/lib/utils";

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
  // Cursores e seleções remotos (y-codemirror.next injeta background-color/border-color inline).
  ".cm-ySelectionCaret": {
    position: "relative",
    borderLeftWidth: "2px" /* TODO(DS2): confirmar valores */,
    borderLeftStyle: "solid",
    borderRight: "none",
    marginLeft: "-1px",
    marginRight: "-1px",
    boxSizing: "border-box",
    display: "inline",
  },
  ".cm-ySelectionCaretDot": {
    display: "none",
  },
  ".cm-ySelectionInfo": {
    position: "absolute",
    top: "auto",
    bottom: "100%",
    left: "-2px",
    marginBottom: "2px" /* TODO(DS2): confirmar valores */,
    padding: "2px 6px" /* TODO(DS2): confirmar valores */,
    borderRadius: "9999px" /* TODO(DS2): confirmar valores */,
    fontFamily: "var(--font-sans, inherit)",
    fontSize: "0.75rem" /* TODO(DS2): confirmar valores */,
    fontStyle: "normal",
    fontWeight: "500" /* TODO(DS2): confirmar valores */,
    lineHeight: "1.2" /* TODO(DS2): confirmar valores */,
    color: "#ffffff" /* TODO(DS2): confirmar valores */,
    backgroundColor: "inherit",
    whiteSpace: "nowrap",
    userSelect: "none",
    pointerEvents: "none",
    opacity: "1",
    zIndex: "20" /* TODO(DS2): confirmar valores */,
  },
  ".cm-yLineSelection": {
    padding: "0",
    margin: "0",
  },
});

export function MarkdownEditor({
  noteId,
  onTextChange,
  className,
}: {
  noteId: string | null;
  onTextChange?: (text: string) => void;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onTextChangeRef = useRef(onTextChange);
  const { room, synced, error } = useYjsRoom(noteId);

  useEffect(() => {
    onTextChangeRef.current = onTextChange;
  }, [onTextChange]);

  // Cria a view apenas quando a sala Yjs estiver conectada e sincronizada; recria se `room` mudar.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !room || !synced) return;

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: room.ytext.toString(),
        extensions: [
          drawSelection(),
          keymap.of([...defaultKeymap, indentWithTab]),
          // `markdownLanguage` = Markdown com GFM (tabelas, tarefas, riscado); `codeLanguages` colore os blocos ```lang.
          markdown({ base: markdownLanguage, codeLanguages: languages }),
          syntaxHighlighting(highlightStyle),
          placeholder("Comece a escrever em Markdown..."),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": "Conteúdo Markdown", spellcheck: "false" }),
          theme,
          yCollab(room.ytext, room.provider.awareness, { undoManager: room.undoManager }),
        ],
      }),
    });

    return () => {
      view.destroy();
    };
  }, [room, synced]);

  useEffect(() => {
    if (!room || !synced) return;

    const handleChange = () => {
      onTextChangeRef.current?.(room.ytext.toString());
    };

    handleChange();
    room.ytext.observe(handleChange);
    return () => {
      room.ytext.unobserve(handleChange);
    };
  }, [room, synced]);

  return (
    <div className={cn("relative", className)}>
      <div ref={hostRef} className="absolute inset-0" />
      {noteId && error ? (
        <div
          role="alert"
          className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-destructive"
        >
          Não foi possível conectar ao editor em tempo real.
        </div>
      ) : noteId && !synced ? (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Carregando…
        </div>
      ) : null}
    </div>
  );
}
