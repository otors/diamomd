import { TriangleAlert, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { ConnectionStatus, PermanentSyncError } from "@/app/hooks/use-yjs-room";
import { Alert, AlertDescription } from "@/components/ui/alert";

export const RECONNECT_BANNER_DELAY_MS = 1000;

export function shouldShowReconnecting({
  initialized,
  status,
  permanentError,
}: {
  initialized: boolean;
  status: ConnectionStatus;
  permanentError: PermanentSyncError | null;
}): boolean {
  return initialized && status !== "connected" && permanentError === null;
}

export function getPermanentErrorMessage(reason: PermanentSyncError, readOnly = false): string {
  if (reason === "not_found") {
    return readOnly
      ? "This note no longer exists. The text remains visible."
      : "This note no longer exists. The text remains visible, but your changes will not be saved.";
  }
  return readOnly
    ? "You no longer have access to this note. The text remains visible."
    : "You no longer have access to this note. The text remains visible, but your changes will not be saved.";
}

/**
 * Delays showing the reconnecting banner to avoid flickering on brief network hiccups.
 */
export function createReconnectDelayTracker(onChange: (visible: boolean) => void, delayMs = RECONNECT_BANNER_DELAY_MS) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let visible = false;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return {
    update(active: boolean) {
      if (!active) {
        clearTimer();
        if (visible) {
          visible = false;
          onChange(false);
        }
        return;
      }
      if (visible || timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        visible = true;
        onChange(true);
      }, delayMs);
    },
    dispose() {
      clearTimer();
    },
  };
}

export function SyncStatusBannerView({
  permanentError,
  showReconnecting,
  readOnly = false,
}: {
  permanentError: PermanentSyncError | null;
  showReconnecting: boolean;
  readOnly?: boolean;
}) {
  if (permanentError) {
    return (
      <Alert variant="destructive" className="rounded-none border-x-0 border-t-0 bg-destructive/10">
        <TriangleAlert aria-hidden />
        <AlertDescription className="text-destructive">
          {getPermanentErrorMessage(permanentError, readOnly)}
        </AlertDescription>
      </Alert>
    );
  }

  if (showReconnecting) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center gap-2 border-b border-border bg-muted/50 px-4 py-1.5 text-xs text-muted-foreground"
      >
        <WifiOff className="size-3.5 shrink-0" aria-hidden />
        <span>
          {readOnly
            ? "Reconnecting… Live updates will resume once the connection is restored."
            : "Reconnecting… Your changes will sync once the connection is restored."}
        </span>
      </div>
    );
  }

  return null;
}

export function SyncStatusBanner({
  initialized,
  status,
  permanentError,
  readOnly = false,
}: {
  initialized: boolean;
  status: ConnectionStatus;
  permanentError: PermanentSyncError | null;
  readOnly?: boolean;
}) {
  const active = shouldShowReconnecting({ initialized, status, permanentError });
  const [delayedVisible, setDelayedVisible] = useState(false);

  useEffect(() => {
    const tracker = createReconnectDelayTracker(setDelayedVisible);
    tracker.update(active);
    return () => {
      tracker.dispose();
    };
  }, [active]);

  return (
    <SyncStatusBannerView
      permanentError={permanentError}
      showReconnecting={active && delayedVisible}
      readOnly={readOnly}
    />
  );
}
