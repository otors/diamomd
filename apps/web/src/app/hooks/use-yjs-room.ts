import { API_PREFIX } from "@diamomd/shared";
import { useEffect, useState } from "react";
import {
  createYjsRoomConnection,
  type ConnectionStatus,
  type PermanentSyncError,
  type YjsRoom,
  type YjsRoomState,
} from "@/lib/collab/yjs-room-connection";
import type { NodeSource } from "@/app/node-source";

export type { ConnectionStatus, PermanentSyncError, YjsRoom };

export type UseYjsRoomResult = YjsRoomState;

type RoomState = { noteId: string; readOnly: boolean } & YjsRoomState;

/** Connects a note's Yjs document and WebSocket provider for the active `noteId`. */
export function useYjsRoom(
  noteId: string | null,
  requestSyncTicket: NodeSource["requestSyncTicket"],
  options?: { readOnly?: boolean },
): UseYjsRoomResult {
  const readOnly = Boolean(options?.readOnly);
  const [state, setState] = useState<RoomState | null>(null);

  useEffect(() => {
    if (!noteId) return;

    const cleanup = createYjsRoomConnection({
      noteId,
      serverUrl: `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${API_PREFIX}/sync`,
      requestSyncTicket,
      lifecycleTarget: window,
      onStateChange: (next) => setState({ noteId, readOnly, ...next }),
    });

    return () => {
      cleanup();
      setState((current) => (current?.noteId === noteId && current.readOnly === readOnly ? null : current));
    };
  }, [noteId, requestSyncTicket, readOnly]);

  if (!noteId || state?.noteId !== noteId || state.readOnly !== readOnly) {
    return {
      room: null,
      synced: false,
      initialized: false,
      status: noteId ? "connecting" : "disconnected",
      permanentError: null,
      error: null,
    };
  }

  return {
    room: state.room,
    synced: state.synced,
    initialized: state.initialized,
    status: state.status,
    permanentError: state.permanentError,
    error: state.error,
  };
}
