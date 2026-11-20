import { Check, Loader2, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { NoteSaveState } from "@/app/hooks/use-anonymous-note";
import { cn } from "@/lib/utils";

const SAVED_VISIBLE_MS = 1800;

/**
 * Floating shadcn-styled status pill that drops down from the top-right of the editor header
 * while saving, confirms with a checkmark, and slides back up after a short delay.
 */
export function SaveStatus({ state }: { state: NoteSaveState }) {
  const [dismissed, setDismissed] = useState(false);
  const [prevState, setPrevState] = useState<NoteSaveState>(state);

  if (state !== prevState) {
    setPrevState(state);
    if (dismissed) setDismissed(false);
  }

  useEffect(() => {
    if (state !== "saved") return;
    const timer = setTimeout(() => setDismissed(true), SAVED_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const visible = state === "saving" || state === "error" || (state === "saved" && !dismissed);

  return (
    <div
      aria-live="polite"
      className={cn(
        "pointer-events-none absolute top-4 right-6 z-30 flex items-center gap-2 rounded-full border bg-popover px-3.5 py-1.5 text-sm text-popover-foreground shadow-md transition-all duration-300 ease-out",
        state === "error" ? "border-destructive/40 text-destructive" : "border-border",
        visible ? "translate-y-0 opacity-100" : "-translate-y-6 opacity-0",
      )}
    >
      {state === "saving" && (
        <>
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">Saving…</span>
        </>
      )}
      {state === "saved" && (
        <>
          <Check className="size-3.5 text-emerald-500" aria-hidden />
          <span>Saved</span>
        </>
      )}
      {state === "error" && (
        <>
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
          <span>Couldn't save. Your next edit will retry.</span>
        </>
      )}
    </div>
  );
}
