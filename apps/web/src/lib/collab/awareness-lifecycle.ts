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
