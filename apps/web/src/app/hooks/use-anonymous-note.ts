import { useCallback, useEffect, useState } from "react";
import { ApiError, getNote } from "@/lib/notes-api";

export type NoteLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string; fallbackSubPath?: string }
  | { status: "not_found" }
  | { status: "ready"; note: { id: string; text: string } };

export type AnonymousNoteController = {
  load: NoteLoadState;
  /** Loads the note again after a load error. */
  retry: () => void;
};

type LoadedState =
  | { key: string; status: "ready"; note: { id: string; text: string } }
  | { key: string; status: "error"; message: string }
  | { key: string; status: "not_found" };

export function useAnonymousNote({ noteId }: { noteId: string | null }): AnonymousNoteController {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadedState | null>(null);
  const requestKey = noteId ? `${noteId}#${attempt}` : "";

  const load: NoteLoadState = !noteId
    ? { status: "idle" }
    : loaded?.key === requestKey
      ? loaded.status === "error"
        ? { status: "error", message: loaded.message }
        : loaded
      : { status: "loading" };

  useEffect(() => {
    if (!noteId) return;

    const controller = new AbortController();
    const key = requestKey;

    getNote(noteId, controller.signal)
      .then((note) => {
        if (controller.signal.aborted) return;
        setLoaded({ key, status: "ready", note: { id: note.id, text: note.text } });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) setLoaded({ key, status: "not_found" });
        else setLoaded({ key, status: "error", message: "Couldn't open this note." });
      });

    return () => {
      controller.abort();
    };
  }, [noteId, requestKey]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  return {
    load,
    retry,
  };
}
