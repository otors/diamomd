import { useCallback, useState } from "react";

const STORAGE_KEY = "diamomd.external-embeds-enabled";

function readPreference(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

/**
 * Persists whether external `<iframe>` embeds load automatically in the Markdown preview.
 * Works identically for anonymous notes and authenticated user treasures.
 */
export function useExternalEmbedsPreference() {
  const [embedsEnabled, setEmbedsEnabledState] = useState<boolean>(readPreference);

  const setEmbedsEnabled = useCallback((next: boolean) => {
    setEmbedsEnabledState(next);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // Ignore storage quota/privacy mode errors; in-memory state still updates.
    }
  }, []);

  const toggleEmbedsEnabled = useCallback(() => {
    setEmbedsEnabled(!embedsEnabled);
  }, [embedsEnabled, setEmbedsEnabled]);

  return { embedsEnabled, setEmbedsEnabled, toggleEmbedsEnabled };
}
