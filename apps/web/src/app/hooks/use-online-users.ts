import { useMemo, useSyncExternalStore } from "react";
import {
  createOnlineUsersStore,
  EMPTY_ONLINE_USERS,
  type AwarenessSource,
  type OnlineUser,
} from "../../lib/collab/online-users.js";

function getServerSnapshot(): OnlineUser[] {
  return EMPTY_ONLINE_USERS;
}

/** Subscribes to Yjs awareness and returns a stable, sorted list of online collaborators. */
export function useOnlineUsers(awareness: AwarenessSource | null | undefined): OnlineUser[] {
  const store = useMemo(() => createOnlineUsersStore(awareness), [awareness]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot);
}
