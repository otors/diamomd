import { useEffect, useState } from "react";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { bindAwarenessLifecycle, resolveDuplicateUserIdentity } from "@/lib/collab/awareness-lifecycle";
import { getLocalUser } from "@/lib/collab/user-identity";
import type { NodeSource } from "@/app/node-source";

export type YjsRoom = {
  ytext: Y.Text;
  provider: WebsocketProvider;
  undoManager: Y.UndoManager;
};

export type UseYjsRoomResult = {
  room: YjsRoom | null;
  synced: boolean;
  error: Error | null;
};

type RoomState = {
  noteId: string;
  room: YjsRoom | null;
  synced: boolean;
  error: Error | null;
};

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** Connects a note's Yjs document and WebSocket provider for the active `noteId`. */
export function useYjsRoom(
  noteId: string | null,
  requestSyncTicket: NodeSource["requestSyncTicket"],
): UseYjsRoomResult {
  const [state, setState] = useState<RoomState | null>(null);

  useEffect(() => {
    if (!noteId) return;

    let cancelled = false;
    const controller = new AbortController();

    let ydoc: Y.Doc | null = null;
    let provider: WebsocketProvider | null = null;
    let undoManager: Y.UndoManager | null = null;
    let onSync: ((isSynced: boolean) => void) | null = null;
    let onAwarenessChange: (() => void) | null = null;

    const publishUser = () => {
      provider?.awareness.setLocalStateField("user", getLocalUser());
    };

    const clearAwareness = () => {
      provider?.awareness.setLocalState(null);
    };

    const unbindLifecycle = bindAwarenessLifecycle(window, {
      onRepublish: publishUser,
      onClear: clearAwareness,
    });

    void requestSyncTicket(noteId, controller.signal)
      .then(({ ticket }) => {
        if (cancelled) return;

        ydoc = new Y.Doc();
        const serverUrl = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/sync`;
        // Ticket is single-use and valid only for the initial connection; reconnects/renewal are out of scope (R9).
        provider = new WebsocketProvider(serverUrl, noteId, ydoc, { params: { ticket } });
        // Awareness (y-protocols 1.0.7): renovação a cada ~15s, outdatedTimeout=30s (remoção em 30-33s em queda abrupta sem close; medido: 30000ms); servidor também remove imediatamente ao fechar o socket.
        publishUser();
        onAwarenessChange = () => {
          if (provider) resolveDuplicateUserIdentity(provider.awareness);
        };
        provider.awareness.on("change", onAwarenessChange);
        const ytext = ydoc.getText("content");
        undoManager = new Y.UndoManager(ytext);

        onSync = (isSynced: boolean) => {
          if (cancelled) return;
          setState((current) => (current?.noteId === noteId ? { ...current, synced: isSynced } : current));
        };
        provider.on("sync", onSync);

        setState({
          noteId,
          room: { ytext, provider, undoManager },
          synced: provider.synced,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (cancelled || isAbortError(error)) return;
        setState({
          noteId,
          room: null,
          synced: false,
          error: error instanceof Error ? error : new Error("Failed to open sync session."),
        });
      });

    return () => {
      cancelled = true;
      controller.abort();
      unbindLifecycle();
      if (provider && onSync) provider.off("sync", onSync);
      if (provider && onAwarenessChange) provider.awareness.off("change", onAwarenessChange);
      // Precisa ocorrer antes de provider.destroy(), pois destroy() chama disconnect() antes de limpar awareness.
      clearAwareness();
      undoManager?.destroy();
      provider?.destroy();
      ydoc?.destroy();
      setState((current) => (current?.noteId === noteId ? null : current));
    };
  }, [noteId, requestSyncTicket]);

  if (!noteId || state?.noteId !== noteId) {
    return { room: null, synced: false, error: null };
  }

  return {
    room: state.room,
    synced: state.synced,
    error: state.error,
  };
}
