import type { OpenNoteResponse } from "@diamomd/shared/notes";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, anonymousPathFromLocation, openAnonymousNote, saveNoteText } from "@/lib/notes-api";

/** How long the editor waits after the last keystroke before saving. */
const SAVE_DELAY_MS = 700;

export type NoteLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; note: OpenNoteResponse };

export type NoteSaveState = "idle" | "saving" | "saved" | "error";

export type AnonymousNoteController = {
  load: NoteLoadState;
  save: NoteSaveState;
  /** Reports text typed in the note tab; saves it after the debounce. */
  change: (text: string) => void;
  /** Loads the note again after a load error. */
  retry: () => void;
};

type LoadedState =
  { key: string; status: "ready"; note: OpenNoteResponse } | { key: string; status: "error"; message: string };

/** One note's save queue. Only one request is in flight, so writes reach the API in order. */
type SaveSession = {
  key: string;
  noteId: string;
  /** Last text the server confirmed, or `null` when a save failed. */
  lastSavedText: string | null;
  latestText: string;
  timer: ReturnType<typeof setTimeout> | null;
  controller: AbortController | null;
  inFlight: boolean;
  disposed: boolean;
};

function describeLoadError(error: unknown): string {
  if (error instanceof ApiError && error.code === "INVALID_PATH") return error.message;
  return "Couldn't open this note. Check that the API is running and try again.";
}

export function useAnonymousNote({ enabled, pathKey }: { enabled: boolean; pathKey: string }): AnonymousNoteController {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadedState | null>(null);
  const [saveState, setSaveState] = useState<{ key: string; status: NoteSaveState }>({
    key: "",
    status: "idle",
  });
  const sessionRef = useRef<SaveSession | null>(null);
  const requestKey = `${pathKey}#${attempt}`;

  const load: NoteLoadState = !enabled
    ? { status: "idle" }
    : loaded?.key === requestKey
      ? loaded.status === "ready"
        ? { status: "ready", note: loaded.note }
        : { status: "error", message: loaded.message }
      : { status: "loading" };

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    const key = requestKey;

    openAnonymousNote(anonymousPathFromLocation(), controller.signal)
      .then((note) => {
        if (controller.signal.aborted) return;
        sessionRef.current = {
          key,
          noteId: note.id,
          lastSavedText: note.text,
          latestText: note.text,
          timer: null,
          controller: null,
          inFlight: false,
          disposed: false,
        };
        setLoaded({ key, status: "ready", note });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ key, status: "error", message: describeLoadError(error) });
      });

    return () => {
      controller.abort();
      const session = sessionRef.current;
      if (session) {
        session.disposed = true;
        session.controller?.abort();
        if (session.timer !== null) clearTimeout(session.timer);
        if (session.lastSavedText !== session.latestText) {
          // Flush pending edits for this note before switching to another note.
          void saveNoteText(session.noteId, session.latestText, { keepalive: true }).catch(() => {});
        }
      }
      sessionRef.current = null;
    };
  }, [enabled, requestKey]);

  const flush = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || session.disposed || session.inFlight) return;

    session.inFlight = true;
    const controller = new AbortController();
    session.controller = controller;

    try {
      // Saving again after the previous response handles edits made while it was in flight,
      // and keeps the server's writes in the same order as they were typed.
      while (!session.disposed && session.lastSavedText !== session.latestText) {
        const text = session.latestText;
        setSaveState({ key: session.key, status: "saving" });
        try {
          await saveNoteText(session.noteId, text, { signal: controller.signal });
        } catch {
          if (session.disposed) return;
          // Unknown whether the server stored this text, so make the next edit save again.
          session.lastSavedText = null;
          setSaveState({ key: session.key, status: "error" });
          return;
        }
        if (session.disposed) return;

        session.lastSavedText = text;
        setSaveState({
          key: session.key,
          status: session.lastSavedText === session.latestText ? "saved" : "saving",
        });
      }
    } finally {
      session.inFlight = false;
      session.controller = null;
    }
  }, []);

  const change = useCallback(
    (text: string) => {
      const session = sessionRef.current;
      if (!session || session.disposed) return;

      session.latestText = text;
      if (session.timer !== null) clearTimeout(session.timer);

      if (session.lastSavedText === text) {
        session.timer = null;
        return;
      }

      session.timer = setTimeout(() => {
        session.timer = null;
        void flush();
      }, SAVE_DELAY_MS);
    },
    [flush],
  );

  useEffect(() => {
    const flushOnPageHide = () => {
      const session = sessionRef.current;
      if (!session || session.disposed || session.lastSavedText === session.latestText) return;

      if (session.timer !== null) {
        clearTimeout(session.timer);
        session.timer = null;
      }

      // Best-effort flush when the user closes or reloads the tab before the debounce fires.
      void saveNoteText(session.noteId, session.latestText, { keepalive: true }).catch(() => {});
    };

    window.addEventListener("pagehide", flushOnPageHide);
    return () => window.removeEventListener("pagehide", flushOnPageHide);
  }, []);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  return {
    load,
    save: saveState.key === requestKey ? saveState.status : "idle",
    change,
    retry,
  };
}
