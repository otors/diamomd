import type { WebsocketProvider } from "y-websocket";
import { colorFromId } from "./user-identity.js";

export type AwarenessSource = WebsocketProvider["awareness"];

export type OnlineUser = {
  clientId: number;
  name: string;
  color: string;
  isLocal: boolean;
};

export const DEFAULT_DISPLAY_NAME = "Anonymous";

export const EMPTY_ONLINE_USERS: OnlineUser[] = [];

/**
 * Resolves the display name for an awareness user entry.
 * Falls back to a single placeholder constant until R10 generated names are wired in.
 */
export function getDisplayName(rawName: unknown): string {
  if (typeof rawName === "string") {
    const trimmed = rawName.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return DEFAULT_DISPLAY_NAME;
}

function resolveUserColor(rawColor: unknown, clientId: number): string {
  if (typeof rawColor === "string") {
    const trimmed = rawColor.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return colorFromId(String(clientId)).color;
}

/**
 * Deduplicates online user entries.
 *
 * Decision (R5): Without user accounts, each tab is effectively a distinct anonymous collaborator,
 * so we render one avatar per awareness `clientId`. When authenticated accounts (R6) are introduced,
 * account-level deduplication can be implemented here without changing callers.
 */
export function dedupeOnlineUsers(users: OnlineUser[]): OnlineUser[] {
  return users;
}

function compareOnlineUsers(a: OnlineUser, b: OnlineUser): number {
  if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
  return a.clientId - b.clientId;
}

/** Builds a sorted, deduplicated list of online users from an Awareness instance. */
export function getOnlineUsers(awareness: AwarenessSource | null | undefined): OnlineUser[] {
  if (!awareness) return EMPTY_ONLINE_USERS;

  const users: OnlineUser[] = [];
  const localClientId = awareness.clientID;

  awareness.getStates().forEach((state, clientId) => {
    if (!state || typeof state !== "object") return;

    const rawUser =
      "user" in state && state.user && typeof state.user === "object"
        ? (state.user as { name?: unknown; color?: unknown })
        : undefined;

    users.push({
      clientId,
      name: getDisplayName(rawUser?.name),
      color: resolveUserColor(rawUser?.color, clientId),
      isLocal: clientId === localClientId,
    });
  });

  const deduped = dedupeOnlineUsers(users);
  deduped.sort(compareOnlineUsers);
  return deduped;
}

function areOnlineUsersEqual(a: OnlineUser[], b: OnlineUser[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;

  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (
      left.clientId !== right.clientId ||
      left.name !== right.name ||
      left.color !== right.color ||
      left.isLocal !== right.isLocal
    ) {
      return false;
    }
  }

  return true;
}

export type OnlineUsersStore = {
  subscribe: (onStoreChange: () => void) => () => void;
  getSnapshot: () => OnlineUser[];
};

/** Creates a referentially stable subscription store backed by `awareness`. */
export function createOnlineUsersStore(awareness: AwarenessSource | null | undefined): OnlineUsersStore {
  let cached: OnlineUser[] = EMPTY_ONLINE_USERS;

  return {
    subscribe: (onStoreChange: () => void) => {
      if (!awareness) return () => {};

      const handleChange = () => {
        onStoreChange();
      };

      awareness.on("change", handleChange);
      return () => {
        awareness.off("change", handleChange);
      };
    },
    getSnapshot: () => {
      const next = getOnlineUsers(awareness);
      if (areOnlineUsersEqual(cached, next)) {
        return cached;
      }
      cached = next;
      return cached;
    },
  };
}
