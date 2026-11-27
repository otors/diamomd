import { useCallback, useEffect, useState } from "react";
import { ApiError, getNote } from "@/lib/notes-api";

export type NoteLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string; fallbackSubPath?: string }
  | { status: "ready"; note: { id: string } };

export type AnonymousNoteController = {
  load: NoteLoadState;
  /** Loads the note again after a load error. */
  retry: () => void;
};

type LoadedState =
  { key: string; status: "ready"; note: { id: string } } | { key: string; status: "error"; message: string };

function describeLoadError(error: unknown): string {
  if (error instanceof ApiError && error.code === "NOTE_NOT_FOUND") return error.message;
  return "Couldn't open this note. Check that the API is running and try again.";
}

export function useAnonymousNote({ noteId }: { noteId: string | null }): AnonymousNoteController {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadedState | null>(null);
  const requestKey = noteId ? `${noteId}#${attempt}` : "";

  const load: NoteLoadState = !noteId
    ? { status: "idle" }
    : loaded?.key === requestKey
      ? loaded.status === "ready"
        ? { status: "ready", note: loaded.note }
        : { status: "error", message: loaded.message }
      : { status: "loading" };

  useEffect(() => {
    if (!noteId) return;

    const controller = new AbortController();
    const key = requestKey;

    getNote(noteId, controller.signal)
      .then((note) => {
        if (controller.signal.aborted) return;
        setLoaded({ key, status: "ready", note: { id: note.id } });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ key, status: "error", message: describeLoadError(error) });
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
