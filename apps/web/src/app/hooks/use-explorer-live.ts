import { API_PREFIX } from "@diamomd/shared";
import { explorerLiveServerMessageSchema, type ExplorerLiveClientMessage } from "@diamomd/shared/vaults";
import { useCallback, useEffect, useRef } from "react";

export const EXPLORER_LIVE_INITIAL_BACKOFF_MS = 200;
export const EXPLORER_LIVE_MAX_BACKOFF_MS = 5000;
export const EXPLORER_LIVE_SELF_SUPPRESS_MS = 1500;
const DEFAULT_CLIENT_COALESCE_MS = 50;

export type ExplorerLiveClientSocket = {
  readonly readyState: number;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: (() => void) | null;
};

const WS_OPEN = 1;

export type CreateSocketFn = (url: string) => ExplorerLiveClientSocket;

export type ExplorerLiveConnection = {
  subscribe: (nodeId: string) => void;
  unsubscribe: (nodeId: string) => void;
  setSubscriptions: (nodeIds: readonly string[]) => void;
  markLocalMutation: (nodeId: string) => void;
  setCallbacks: (callbacks: {
    onChildrenChanged: (nodeId: string) => void;
    onReconnect?: (nodeIds: string[]) => void;
  }) => void;
  destroy: () => void;
};

function defaultWebSocketUrl(): string {
  if (typeof window === "undefined") return "";
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${API_PREFIX}/explorer/live`;
}

function defaultCreateSocket(url: string): ExplorerLiveClientSocket {
  return new WebSocket(url) as unknown as ExplorerLiveClientSocket;
}

function isPermanentCloseCode(code: number): boolean {
  return code >= 4400 && code < 4500;
}

export function createExplorerLiveConnection({
  url = defaultWebSocketUrl(),
  createSocket = defaultCreateSocket,
  onChildrenChanged = () => {},
  onReconnect,
  coalesceMs = DEFAULT_CLIENT_COALESCE_MS,
  selfSuppressMs = EXPLORER_LIVE_SELF_SUPPRESS_MS,
  now = () => Date.now(),
}: {
  url?: string;
  createSocket?: CreateSocketFn;
  onChildrenChanged?: (nodeId: string) => void;
  onReconnect?: (nodeIds: string[]) => void;
  coalesceMs?: number;
  selfSuppressMs?: number;
  now?: () => number;
} = {}): ExplorerLiveConnection {
  const desired = new Set<string>();
  const suppressed = new Map<string, { until: number; used: boolean }>();
  const coalesceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  let currentOnChildrenChanged = onChildrenChanged;
  let currentOnReconnect = onReconnect;
  let socket: ExplorerLiveClientSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;
  let hasConnectedOnce = false;
  let permanentStop = false;
  let destroyed = false;

  function sendControl(msg: ExplorerLiveClientMessage) {
    if (socket && socket.readyState === WS_OPEN) {
      socket.send(JSON.stringify(msg));
    }
  }

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function clearSocket() {
    if (!socket) return;
    const old = socket;
    socket = null;
    old.onopen = null;
    old.onmessage = null;
    old.onclose = null;
    old.onerror = null;
    old.close(1000, "closed");
  }

  function emitChildrenChanged(nodeId: string) {
    if (destroyed || !desired.has(nodeId)) return;

    const entry = suppressed.get(nodeId);
    if (entry) {
      if (now() <= entry.until && !entry.used) {
        entry.used = true;
        return;
      }
      suppressed.delete(nodeId);
    }

    currentOnChildrenChanged(nodeId);
  }

  function scheduleChildrenChanged(nodeId: string) {
    if (destroyed || !desired.has(nodeId)) return;
    if (coalesceMs <= 0) {
      emitChildrenChanged(nodeId);
      return;
    }
    if (coalesceTimers.has(nodeId)) return;

    const timer = setTimeout(() => {
      coalesceTimers.delete(nodeId);
      emitChildrenChanged(nodeId);
    }, coalesceMs);
    coalesceTimers.set(nodeId, timer);
  }

  function scheduleReconnect() {
    if (destroyed || permanentStop || desired.size === 0 || reconnectTimer !== null) return;
    const delay = Math.min(EXPLORER_LIVE_INITIAL_BACKOFF_MS * 2 ** reconnectAttempts, EXPLORER_LIVE_MAX_BACKOFF_MS);
    reconnectAttempts++;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      ensureConnected();
    }, delay);
  }

  function ensureConnected() {
    if (destroyed || permanentStop || desired.size === 0 || socket !== null || !url) return;
    clearReconnectTimer();

    const ws = createSocket(url);
    socket = ws;

    ws.onopen = () => {
      if (destroyed || socket !== ws) return;
      reconnectAttempts = 0;
      const ids = [...desired];
      for (const nodeId of ids) {
        sendControl({ type: "subscribe", nodeId });
      }
      if (hasConnectedOnce) {
        currentOnReconnect?.(ids);
      }
      hasConnectedOnce = true;
    };

    ws.onmessage = (event) => {
      if (destroyed || socket !== ws || typeof event.data !== "string") return;
      let raw: unknown;
      try {
        raw = JSON.parse(event.data);
      } catch {
        return;
      }
      const parsed = explorerLiveServerMessageSchema.safeParse(raw);
      if (!parsed.success) return;

      if (parsed.data.type === "children_changed") {
        scheduleChildrenChanged(parsed.data.nodeId);
      }
    };

    ws.onclose = (event) => {
      if (socket !== ws) return;
      socket = null;
      if (destroyed || desired.size === 0) return;
      if (isPermanentCloseCode(event.code)) {
        permanentStop = true;
        return;
      }
      scheduleReconnect();
    };

    ws.onerror = () => {
      // Errors are followed by onclose; keep explorer usable without surfacing technical errors.
    };
  }

  function subscribe(nodeId: string) {
    if (destroyed || desired.has(nodeId)) return;
    desired.add(nodeId);
    if (socket && socket.readyState === WS_OPEN) {
      sendControl({ type: "subscribe", nodeId });
    } else {
      ensureConnected();
    }
  }

  function unsubscribe(nodeId: string) {
    if (!desired.delete(nodeId)) return;
    const timer = coalesceTimers.get(nodeId);
    if (timer !== undefined) {
      clearTimeout(timer);
      coalesceTimers.delete(nodeId);
    }
    if (socket && socket.readyState === WS_OPEN) {
      sendControl({ type: "unsubscribe", nodeId });
    }
    if (desired.size === 0) {
      clearReconnectTimer();
      clearSocket();
    }
  }

  function setSubscriptions(nodeIds: readonly string[]) {
    const next = new Set(nodeIds);
    for (const existing of [...desired]) {
      if (!next.has(existing)) unsubscribe(existing);
    }
    for (const id of next) {
      if (!desired.has(id)) subscribe(id);
    }
  }

  function markLocalMutation(nodeId: string) {
    suppressed.set(nodeId, { until: now() + selfSuppressMs, used: false });
  }

  function destroy() {
    destroyed = true;
    desired.clear();
    suppressed.clear();
    for (const timer of coalesceTimers.values()) clearTimeout(timer);
    coalesceTimers.clear();
    clearReconnectTimer();
    clearSocket();
  }

  return {
    subscribe,
    unsubscribe,
    setSubscriptions,
    markLocalMutation,
    setCallbacks: (callbacks) => {
      currentOnChildrenChanged = callbacks.onChildrenChanged;
      currentOnReconnect = callbacks.onReconnect;
    },
    destroy,
  };
}

export type UseExplorerLiveOptions = {
  enabled: boolean;
  /** Reconnects cleanly when the Treasure or grant version changes. */
  connectionKey: string;
  subscribedIds: readonly string[];
  onChildrenChanged: (nodeId: string) => void;
  onReconnect?: (nodeIds: string[]) => void;
  createSocket?: CreateSocketFn;
};

export function useExplorerLive({
  enabled,
  connectionKey,
  subscribedIds,
  onChildrenChanged,
  onReconnect,
  createSocket,
}: UseExplorerLiveOptions) {
  const effectiveKey = enabled ? connectionKey : "";
  const connectionRef = useRef<ExplorerLiveConnection | null>(null);
  const callbacksRef = useRef({ onChildrenChanged, onReconnect });
  const subscribedIdsRef = useRef(subscribedIds);

  useEffect(() => {
    callbacksRef.current = { onChildrenChanged, onReconnect };
    connectionRef.current?.setCallbacks({ onChildrenChanged, onReconnect });
  }, [onChildrenChanged, onReconnect]);

  useEffect(() => {
    subscribedIdsRef.current = subscribedIds;
    connectionRef.current?.setSubscriptions(subscribedIds);
  }, [subscribedIds]);

  useEffect(() => {
    if (!effectiveKey) return;
    const conn = createExplorerLiveConnection({
      ...(createSocket ? { createSocket } : {}),
      onChildrenChanged: (nodeId) => callbacksRef.current.onChildrenChanged(nodeId),
      onReconnect: (nodeIds) => callbacksRef.current.onReconnect?.(nodeIds),
    });
    connectionRef.current = conn;
    conn.setSubscriptions(subscribedIdsRef.current);
    return () => {
      if (connectionRef.current === conn) connectionRef.current = null;
      conn.destroy();
    };
  }, [effectiveKey, createSocket]);

  const markLocalMutation = useCallback((nodeId: string) => {
    connectionRef.current?.markLocalMutation(nodeId);
  }, []);

  return { markLocalMutation };
}
