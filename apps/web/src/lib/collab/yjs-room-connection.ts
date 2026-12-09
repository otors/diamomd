import type { SyncTicketResponse } from "@diamomd/shared/notes";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { ApiError } from "../notes-api.js";
import { bindAwarenessLifecycle, resolveDuplicateUserIdentity } from "./awareness-lifecycle.js";
import { getLocalUser } from "./user-identity.js";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";
export type PermanentSyncError = "unauthorized" | "forbidden" | "not_found";

export const MAX_BACKOFF_MS = 5000;
const INITIAL_BACKOFF_MS = 200;

export type YjsRoom = {
  ytext: Y.Text;
  provider: WebsocketProvider;
  undoManager: Y.UndoManager;
};

export type YjsRoomState = {
  room: YjsRoom | null;
  synced: boolean;
  initialized: boolean;
  status: ConnectionStatus;
  permanentError: PermanentSyncError | null;
  error: Error | null;
};

export type CreateProviderFn = (
  serverUrl: string,
  roomname: string,
  doc: Y.Doc,
  options: ConstructorParameters<typeof WebsocketProvider>[3],
) => WebsocketProvider;

export type YjsRoomConnectionOptions = {
  noteId: string;
  serverUrl: string;
  requestSyncTicket: (noteId: string, signal?: AbortSignal) => Promise<SyncTicketResponse>;
  onStateChange: (next: YjsRoomState) => void;
  lifecycleTarget: EventTarget;
  createProvider?: CreateProviderFn;
};

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function classifyCloseCode(code: number): PermanentSyncError | null {
  if (code < 4400 || code >= 4500) return null;
  if (code === 4403) return "forbidden";
  if (code === 4404) return "not_found";
  return "unauthorized";
}

function classifyTicketError(error: unknown): PermanentSyncError | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 404) return "not_found";
  if (error.status === 403) return "forbidden";
  if (error.status === 401) return "unauthorized";
  return null;
}

function computeBackoffMs(attempts: number): number {
  return Math.min(INITIAL_BACKOFF_MS * 2 ** attempts, MAX_BACKOFF_MS);
}

const defaultCreateProvider: CreateProviderFn = (serverUrl, roomname, doc, options) =>
  new WebsocketProvider(serverUrl, roomname, doc, options);

/**
 * Manages the lifecycle of a single note's Yjs document and WebSocket connection,
 * renewing single-use tickets before every reconnect and stopping on permanent errors.
 */
export function createYjsRoomConnection({
  noteId,
  serverUrl,
  requestSyncTicket,
  onStateChange,
  lifecycleTarget,
  createProvider = defaultCreateProvider,
}: YjsRoomConnectionOptions): () => void {
  let cancelled = false;
  let permanent = false;
  let attempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let activeTicketController: AbortController | null = null;

  let ydoc: Y.Doc | null = null;
  let provider: WebsocketProvider | null = null;
  let undoManager: Y.UndoManager | null = null;
  let onSync: ((isSynced: boolean) => void) | null = null;
  let onStatus: ((event: { status: ConnectionStatus }) => void) | null = null;
  let onConnectionClose: ((event: { code: number } | null) => void) | null = null;
  let onAwarenessChange: (() => void) | null = null;

  let current: YjsRoomState = {
    room: null,
    synced: false,
    initialized: false,
    status: "connecting",
    permanentError: null,
    error: null,
  };

  const emit = (patch: Partial<YjsRoomState>) => {
    if (cancelled) return;
    current = { ...current, ...patch };
    onStateChange(current);
  };

  const clearPendingReconnect = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (activeTicketController !== null) {
      activeTicketController.abort();
      activeTicketController = null;
    }
  };

  const publishUser = () => {
    provider?.awareness.setLocalStateField("user", getLocalUser());
  };

  const clearAwareness = () => {
    provider?.awareness.setLocalState(null);
  };

  const unbindLifecycle = bindAwarenessLifecycle(lifecycleTarget, {
    onRepublish: publishUser,
    onClear: clearAwareness,
  });

  const stopPermanently = (reason: PermanentSyncError, error: Error) => {
    permanent = true;
    clearPendingReconnect();
    if (provider) {
      provider.shouldConnect = false;
      provider.disconnect();
    }
    emit({
      synced: false,
      status: "disconnected",
      permanentError: reason,
      error,
    });
  };

  const scheduleReconnect = () => {
    if (cancelled || permanent) return;
    if (reconnectTimer !== null || activeTicketController !== null) return;
    const delayMs = computeBackoffMs(attempts);
    attempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void connectWithFreshTicket();
    }, delayMs);
  };

  const attachProvider = (ticket: string) => {
    ydoc = new Y.Doc();
    // Disable y-websocket's internal reconnect timer via shouldReconnect: () => false so we can
    // fetch a fresh single-use ticket before every reconnect attempt.
    provider = createProvider(serverUrl, noteId, ydoc, {
      params: { ticket },
      maxBackoffTime: MAX_BACKOFF_MS,
      shouldReconnect: () => false,
    });

    publishUser();
    onAwarenessChange = () => {
      if (provider) resolveDuplicateUserIdentity(provider.awareness);
    };
    provider.awareness.on("change", onAwarenessChange);

    const ytext = ydoc.getText("content");
    undoManager = new Y.UndoManager(ytext);

    onSync = (isSynced: boolean) => {
      if (cancelled) return;
      if (isSynced) attempts = 0;
      emit({
        synced: isSynced,
        initialized: current.initialized || isSynced,
      });
    };
    provider.on("sync", onSync);

    onStatus = ({ status }) => {
      if (cancelled || permanent) return;
      emit({ status });
    };
    provider.on("status", onStatus);

    onConnectionClose = (event) => {
      // Also prevent y-websocket's internal setupWS timer when event is null (idle watchdog).
      if (provider) provider.shouldConnect = false;
      if (cancelled || permanent) return;

      const reason = event != null ? classifyCloseCode(event.code) : null;
      if (reason) {
        stopPermanently(reason, new Error(`Sync connection closed (${reason}).`));
        return;
      }

      emit({ status: "disconnected" });
      scheduleReconnect();
    };
    provider.on("connection-close", onConnectionClose);

    emit({
      room: { ytext, provider, undoManager },
      synced: provider.synced,
      initialized: current.initialized || provider.synced,
      status: "connecting",
      error: null,
    });
  };

  async function connectWithFreshTicket(): Promise<void> {
    if (cancelled || permanent) return;

    const controller = new AbortController();
    activeTicketController = controller;
    emit({ status: "connecting" });

    try {
      const { ticket } = await requestSyncTicket(noteId, controller.signal);
      if (activeTicketController === controller) activeTicketController = null;
      if (cancelled || controller.signal.aborted || permanent) return;

      if (!provider) {
        attachProvider(ticket);
      } else {
        provider.params = { ...provider.params, ticket };
        provider.connect();
      }
    } catch (error: unknown) {
      if (activeTicketController === controller) activeTicketController = null;
      if (cancelled || isAbortError(error) || permanent) return;

      const reason = classifyTicketError(error);
      if (reason) {
        stopPermanently(reason, error instanceof Error ? error : new Error("Failed to open sync session."));
        return;
      }

      emit({ status: "disconnected" });
      scheduleReconnect();
    }
  }

  void connectWithFreshTicket();

  return () => {
    cancelled = true;
    clearPendingReconnect();
    unbindLifecycle();
    if (provider && onSync) provider.off("sync", onSync);
    if (provider && onStatus) provider.off("status", onStatus);
    if (provider && onConnectionClose) provider.off("connection-close", onConnectionClose);
    if (provider && onAwarenessChange) provider.awareness.off("change", onAwarenessChange);
    // Precisa ocorrer antes de provider.destroy(), pois destroy() chama disconnect() antes de limpar awareness.
    clearAwareness();
    undoManager?.destroy();
    provider?.destroy();
    ydoc?.destroy();
  };
}
