import { pickUniqueColor, pickUniqueGemName, saveSessionUserIdentity, type UserColor } from "./user-identity.js";

export type AwarenessLifecycleTarget = {
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
};

export type AwarenessLifecycleHandlers = {
  onRepublish: () => void;
  onClear: () => void;
};

/**
 * Registers page lifecycle listeners to clear awareness on unload/hide and republish
 * the local user state when a page is restored from bfcache (`pageshow` with `persisted`).
 */
export function bindAwarenessLifecycle(
  target: AwarenessLifecycleTarget,
  { onRepublish, onClear }: AwarenessLifecycleHandlers,
): () => void {
  const handlePageShow = (event: Event) => {
    if ("persisted" in event && event.persisted === true) {
      onRepublish();
    }
  };

  target.addEventListener("pagehide", onClear);
  target.addEventListener("beforeunload", onClear);
  target.addEventListener("pageshow", handlePageShow);

  return () => {
    target.removeEventListener("pagehide", onClear);
    target.removeEventListener("beforeunload", onClear);
    target.removeEventListener("pageshow", handlePageShow);
  };
}

type AwarenessLike = {
  clientID: number;
  getStates: () => Map<number, Record<string, unknown>>;
  getLocalState: () => Record<string, unknown> | null;
  setLocalStateField: (field: string, value: unknown) => void;
};

/**
 * Resolves display-name and color collisions deterministically: if another connected client
 * with a smaller `clientID` holds the same `user.name` or `user.color`, picks a free one.
 */
export function resolveDuplicateUserIdentity(awareness: AwarenessLike): void {
  const localState = awareness.getLocalState();
  const localUser = localState?.user as { name?: string; color?: string; colorLight?: string } | undefined;
  if (!localUser?.name || !localUser?.color) return;

  const takenNames = new Set<string>();
  const takenColors = new Set<string>();
  let hasNameCollision = false;
  let hasColorCollision = false;

  awareness.getStates().forEach((state, clientId) => {
    if (clientId === awareness.clientID) return;
    const peerUser = state.user as { name?: string; color?: string } | undefined;
    if (peerUser?.name) {
      takenNames.add(peerUser.name);
      if (peerUser.name === localUser.name && clientId < awareness.clientID) {
        hasNameCollision = true;
      }
    }
    if (peerUser?.color) {
      takenColors.add(peerUser.color);
      if (peerUser.color === localUser.color && clientId < awareness.clientID) {
        hasColorCollision = true;
      }
    }
  });

  if (!hasNameCollision && !hasColorCollision) return;

  const nextColor = hasColorCollision
    ? pickUniqueColor(takenColors)
    : {
        color: localUser.color as UserColor["color"],
        colorLight: localUser.colorLight ?? `${localUser.color}38`,
      };

  const nextUser = {
    ...localUser,
    name: hasNameCollision ? pickUniqueGemName(takenNames) : localUser.name,
    color: nextColor.color,
    colorLight: nextColor.colorLight,
  };

  saveSessionUserIdentity(nextUser);
  awareness.setLocalStateField("user", nextUser);
}
