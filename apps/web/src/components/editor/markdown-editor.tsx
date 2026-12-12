import { defaultKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Compartment, EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { yCollab } from "y-codemirror.next";
import { useYjsRoom, type PermanentSyncError, type UseYjsRoomResult, type YjsRoom } from "@/app/hooks/use-yjs-room";
import type { NodeSource } from "@/app/node-source";
import { cn } from "@/lib/utils";
import { remoteCursorThemeRules } from "./remote-cursor-theme";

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
  ...remoteCursorThemeRules,
});

export type EditorOverlayState = "error" | "loading" | null;

/** Determines whether the editor should be covered by an initial loading/error overlay. */
export function getEditorOverlayState({
  noteId,
  initialized,
  permanentError,
  error,
}: {
  noteId: string | null;
  initialized: boolean;
  permanentError: PermanentSyncError | null;
  error: Error | null;
}): EditorOverlayState {
  if (!noteId || initialized) return null;
  if (permanentError || error) return "error";
  return "loading";
}

/** Creates the CodeMirror state bound to a Yjs room with a dynamic read-only compartment. */
export function createMarkdownEditorState(
  room: YjsRoom,
  readOnlyCompartment: Compartment,
  readOnly: boolean,
): EditorState {
  return EditorState.create({
    doc: room.ytext.toString(),
    extensions: [
      drawSelection(),
      keymap.of([...defaultKeymap, indentWithTab]),
      // `markdownLanguage` = Markdown com GFM (tabelas, tarefas, riscado); `codeLanguages` colore os blocos ```lang.
      markdown({ base: markdownLanguage, codeLanguages: languages }),
      syntaxHighlighting(highlightStyle),
      placeholder("Start writing in Markdown..."),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ "aria-label": "Markdown content", spellcheck: "false" }),
      readOnlyCompartment.of(EditorState.readOnly.of(readOnly)),
      theme,
      yCollab(room.ytext, room.provider.awareness, { undoManager: room.undoManager }),
    ],
  });
}

export function MarkdownEditor({
  noteId,
  yjsRoom,
  requestSyncTicket,
  readOnly = false,
  onTextChange,
  className,
}: {
  noteId: string | null;
  yjsRoom?: UseYjsRoomResult;
  requestSyncTicket: NodeSource["requestSyncTicket"];
  readOnly?: boolean;
  onTextChange?: (text: string) => void;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const readOnlyCompartmentRef = useRef(new Compartment());
  const onTextChangeRef = useRef(onTextChange);
  const internalRoom = useYjsRoom(yjsRoom ? null : noteId, requestSyncTicket, { readOnly });
  const { room, initialized, permanentError, error } = yjsRoom ?? internalRoom;
  const effectiveReadOnly = Boolean(readOnly || permanentError);
  const effectiveReadOnlyRef = useRef(effectiveReadOnly);

  useEffect(() => {
    onTextChangeRef.current = onTextChange;
  }, [onTextChange]);

  useEffect(() => {
    effectiveReadOnlyRef.current = effectiveReadOnly;
    viewRef.current?.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure(EditorState.readOnly.of(effectiveReadOnly)),
    });
  }, [effectiveReadOnly]);

  // Cria a view uma única vez após o primeiro sync (`initialized`); quedas posteriores não a destroem.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !room || !initialized) return;

    const view = new EditorView({
      parent: host,
      state: createMarkdownEditorState(room, readOnlyCompartmentRef.current, effectiveReadOnlyRef.current),
    });
    viewRef.current = view;

    return () => {
      if (viewRef.current === view) viewRef.current = null;
      view.destroy();
    };
  }, [room, initialized]);

  useEffect(() => {
    if (!room || !initialized) return;

    const handleChange = () => {
      onTextChangeRef.current?.(room.ytext.toString());
    };

    handleChange();
    room.ytext.observe(handleChange);
    return () => {
      room.ytext.unobserve(handleChange);
    };
  }, [room, initialized]);

  const overlay = getEditorOverlayState({ noteId, initialized, permanentError, error });

  return (
    <div className={cn("relative", className)}>
      <div ref={hostRef} className="absolute inset-0" />
      {overlay === "error" ? (
        <div
          role="alert"
          className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-destructive"
        >
          Couldn't connect to the live editor.
        </div>
      ) : overlay === "loading" ? (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Loading…
        </div>
      ) : null}
    </div>
  );
}
