import type { AccessMode, NodeAccessRules, NodeAccessSettingsResponse } from "@diamomd/shared/vaults";
import { Check, Loader2, RotateCcw, ShieldAlert, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { clearNodeAccessMode, getNodeAccessSettings, setNodeAccessMode } from "@/lib/nodes-api";
import { ApiError } from "@/lib/notes-api";
import { cn } from "@/lib/utils";

export type AccessModeOption = {
  mode: AccessMode;
  label: string;
  description: string;
};

export const ACCESS_MODE_OPTIONS: readonly AccessModeOption[] = [
  { mode: "public_read", label: "Public read-only", description: "Anyone can read." },
  { mode: "public_write", label: "Public read-write", description: "Anyone can read and edit." },
  { mode: "private", label: "Private", description: "Access requires a rule." },
];

export type PendingConfirmation =
  | {
      kind: "set_mode";
      mode: AccessMode;
      title: string;
      warnings: string[];
      confirmLabel: string;
      destructive?: boolean;
    }
  | {
      kind: "clear_mode";
      title: string;
      warnings: string[];
      confirmLabel: string;
      destructive?: boolean;
    };

export type AccessSettingsLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: NodeAccessSettingsResponse };

function hasAnyRules(rules: NodeAccessRules): boolean {
  return (
    rules.allowlists.read.length > 0 || rules.allowlists.write.length > 0 || rules.secrets.read || rules.secrets.write
  );
}

export function getModeChangeConfirmation(
  settings: NodeAccessSettingsResponse,
  targetMode: AccessMode,
): PendingConfirmation | null {
  const warnings: string[] = [];

  if (targetMode === "public_write") {
    warnings.push("Anyone with the link will be able to read and edit this node.");
  }

  if (settings.own === null && settings.governingNode !== null && hasAnyRules(settings.effective)) {
    warnings.push(
      `This creates own settings for this node. Allowlists and secrets from ${settings.governingNode.displayName} will stop applying here and are not copied.`,
    );
  }

  if (settings.own !== null) {
    if (targetMode === "public_write" && hasAnyRules(settings.own)) {
      warnings.push(
        "Stored allowlists and secrets remain saved, but they have no effect while the node is public read-write.",
      );
    } else if (targetMode === "public_read" && (settings.own.allowlists.read.length > 0 || settings.own.secrets.read)) {
      warnings.push(
        "Your read-only allowlist and read secret remain stored, but they have no effect in public read-only mode.",
      );
    }
  }

  if (warnings.length === 0) return null;

  return {
    kind: "set_mode",
    mode: targetMode,
    title:
      targetMode === "public_write"
        ? "Make this node public read-write?"
        : targetMode === "public_read"
          ? "Switch to public read-only?"
          : "Replace inherited settings?",
    warnings,
    confirmLabel: targetMode === "public_write" ? "Make public read-write" : "Apply mode",
    destructive: targetMode === "public_write",
  };
}

export function getRestoreInheritanceConfirmation(settings: NodeAccessSettingsResponse): PendingConfirmation {
  const warnings = [
    "This removes this node's own mode, allowlists, and secrets. Anyone relying on a secret set on this node will lose access.",
  ];
  if (settings.own && (settings.own.allowlists.read.length > 0 || settings.own.allowlists.write.length > 0)) {
    warnings.push("Users on this node's allowlists will also lose access unless an ancestor grants it.");
  }

  return {
    kind: "clear_mode",
    title: "Use inherited settings?",
    warnings,
    confirmLabel: "Use inherited settings",
    destructive: true,
  };
}

export function describeSettingsSource(settings: NodeAccessSettingsResponse): {
  badge: string;
  heading: string;
  description: string;
} {
  if (settings.own !== null) {
    return {
      badge: "Custom settings",
      heading: "Using this node's own settings",
      description: "Ancestor settings are replaced, not added to these rules.",
    };
  }
  if (settings.governingNode !== null) {
    return {
      badge: "Inherited",
      heading: `Inheriting settings from ${settings.governingNode.displayName}`,
      description: "Choosing a mode below creates own settings for this node and stops inheriting.",
    };
  }
  return {
    badge: "Default",
    heading: "Using default settings",
    description: "No ancestor has custom settings, so public read-only applies by default.",
  };
}

export function describeAccessError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status < 500 && error.message) return error.message;
  return fallback;
}

export function shouldFetchAccessSettings({
  open,
  nodeId,
  isOwner,
}: {
  open: boolean;
  nodeId: string | null;
  isOwner: boolean;
}): boolean {
  return open && isOwner && nodeId !== null;
}

export function useNodeAccessSettings({
  open,
  nodeId,
  isOwner,
}: {
  open: boolean;
  nodeId: string | null;
  isOwner: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    state: Exclude<AccessSettingsLoadState, { status: "idle" | "loading" }>;
  } | null>(null);

  const shouldFetch = shouldFetchAccessSettings({ open, nodeId, isOwner });
  const requestKey = shouldFetch ? `${nodeId}#${attempt}` : null;

  useEffect(() => {
    if (!shouldFetch || !nodeId || !requestKey) return;
    const controller = new AbortController();

    getNodeAccessSettings(nodeId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setLoaded({ key: requestKey, state: { status: "ready", data } });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({
          key: requestKey,
          state: {
            status: "error",
            message: describeAccessError(error, "Couldn't load access settings. Try again in a moment."),
          },
        });
      });

    return () => controller.abort();
  }, [shouldFetch, nodeId, requestKey]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  const replaceData = useCallback(
    (data: NodeAccessSettingsResponse) => {
      if (requestKey) setLoaded({ key: requestKey, state: { status: "ready", data } });
    },
    [requestKey],
  );

  if (!shouldFetch || !requestKey) return { state: { status: "idle" } as const, retry, replaceData };
  if (!loaded || loaded.key !== requestKey) return { state: { status: "loading" } as const, retry, replaceData };
  return { state: loaded.state, retry, replaceData };
}

export type AccessSettingsViewProps = {
  nodeName: string;
  loadState: AccessSettingsLoadState;
  optimisticMode: AccessMode | null;
  saving: boolean;
  saveFeedback: { kind: "saved" } | { kind: "error"; message: string } | null;
  confirmation: PendingConfirmation | null;
  onRetry: () => void;
  onSelectMode: (mode: AccessMode) => void;
  onRequestRestoreInheritance: () => void;
  onConfirmPending: () => void;
  onCancelPending: () => void;
};

export function AccessSettingsView({
  nodeName,
  loadState,
  optimisticMode,
  saving,
  saveFeedback,
  confirmation,
  onRetry,
  onSelectMode,
  onRequestRestoreInheritance,
  onConfirmPending,
  onCancelPending,
}: AccessSettingsViewProps) {
  const activeMode = loadState.status === "ready" ? (optimisticMode ?? loadState.data.effective.mode) : null;
  const source = loadState.status === "ready" ? describeSettingsSource(loadState.data) : null;

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
          <DialogTitle className="text-lg font-semibold">Sharing &amp; access</DialogTitle>
          {saving && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              Saving…
            </span>
          )}
          {!saving && saveFeedback?.kind === "saved" && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-success" role="status">
              <Check className="size-3.5" aria-hidden />
              Saved
            </span>
          )}
          {!saving && !saveFeedback && source && <span className="text-xs text-muted-foreground">{source.badge}</span>}
        </div>
        <DialogDescription className="truncate">{nodeName}</DialogDescription>
      </DialogHeader>

      {loadState.status === "loading" && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4" role="status">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
            Loading access settings…
          </div>
          <p className="text-xs text-muted-foreground">
            Retrieving this node&apos;s mode and resolved source. Mode selection is unavailable until loading completes.
          </p>
        </div>
      )}

      {loadState.status === "error" && (
        <Alert variant="destructive">
          <TriangleAlert className="size-4" aria-hidden />
          <AlertTitle>Couldn&apos;t load access settings</AlertTitle>
          <AlertDescription className="flex flex-col gap-3">
            <span>{loadState.message} Your access settings haven&apos;t been changed.</span>
            <div>
              <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                Retry loading
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {loadState.status === "ready" && source && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{source.heading}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{source.description}</p>
            </div>
            {loadState.data.own !== null && (
              <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onRequestRestoreInheritance}>
                <RotateCcw data-icon="inline-start" aria-hidden />
                Use inherited settings
              </Button>
            )}
          </div>

          {saveFeedback?.kind === "error" && (
            <Alert variant="destructive">
              <TriangleAlert className="size-4" aria-hidden />
              <AlertTitle>Couldn&apos;t update access settings</AlertTitle>
              <AlertDescription>{saveFeedback.message}</AlertDescription>
            </Alert>
          )}

          {confirmation ? (
            <div
              role="alertdialog"
              aria-label={confirmation.title}
              className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                <div className="flex flex-col gap-1.5">
                  <p className="text-sm font-semibold">{confirmation.title}</p>
                  <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                    {confirmation.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onCancelPending}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={confirmation.destructive ? "destructive" : "default"}
                  disabled={saving}
                  onClick={onConfirmPending}
                >
                  {confirmation.confirmLabel}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">Access mode</span>
                <span className="text-xs text-muted-foreground">Choose one mode</span>
              </div>
              <div role="radiogroup" aria-label="Access mode" className="grid gap-2.5 sm:grid-cols-3">
                {ACCESS_MODE_OPTIONS.map((option) => {
                  const selected = activeMode === option.mode;
                  return (
                    <button
                      key={option.mode}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={saving}
                      onClick={() => onSelectMode(option.mode)}
                      className={cn(
                        "flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60",
                        selected
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "border-border bg-card hover:border-ring",
                      )}
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        <span
                          aria-hidden
                          className={cn(
                            "size-3.5 shrink-0 rounded-full border",
                            selected ? "border-4 border-primary bg-background" : "border-muted-foreground/50",
                          )}
                        />
                        {option.label}
                      </span>
                      <span className="text-xs text-muted-foreground">{option.description}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      <DialogFooter showCloseButton />
    </div>
  );
}

export function AccessSettingsDialog({
  open,
  onOpenChange,
  nodeId,
  nodeName,
  isOwner,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodeId: string | null;
  nodeName: string;
  isOwner: boolean;
}) {
  const { state: loadState, retry, replaceData } = useNodeAccessSettings({ open, nodeId, isOwner });
  const [optimisticMode, setOptimisticMode] = useState<AccessMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ kind: "saved" } | { kind: "error"; message: string } | null>(null);
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);

  const resetTransientState = useCallback(() => {
    setOptimisticMode(null);
    setSaving(false);
    setSaveFeedback(null);
    setConfirmation(null);
  }, []);

  const applyMode = useCallback(
    async (mode: AccessMode) => {
      if (!nodeId) return;
      setConfirmation(null);
      setSaveFeedback(null);
      setOptimisticMode(mode);
      setSaving(true);
      try {
        await setNodeAccessMode(nodeId, mode);
        const refreshed = await getNodeAccessSettings(nodeId);
        replaceData(refreshed);
        setOptimisticMode(null);
        setSaveFeedback({ kind: "saved" });
      } catch (error) {
        setOptimisticMode(null);
        setSaveFeedback({
          kind: "error",
          message: describeAccessError(error, "Couldn't save the access mode. Reverted to the saved setting."),
        });
      } finally {
        setSaving(false);
      }
    },
    [nodeId, replaceData],
  );

  const applyRestoreInheritance = useCallback(async () => {
    if (!nodeId) return;
    setConfirmation(null);
    setSaveFeedback(null);
    setSaving(true);
    try {
      await clearNodeAccessMode(nodeId);
      const refreshed = await getNodeAccessSettings(nodeId);
      replaceData(refreshed);
      setOptimisticMode(null);
      setSaveFeedback({ kind: "saved" });
    } catch (error) {
      setSaveFeedback({
        kind: "error",
        message: describeAccessError(error, "Couldn't restore inherited settings. Your custom settings remain active."),
      });
    } finally {
      setSaving(false);
    }
  }, [nodeId, replaceData]);

  const handleSelectMode = useCallback(
    (mode: AccessMode) => {
      if (loadState.status !== "ready" || saving) return;
      if (loadState.data.own?.mode === mode) return;

      const pending = getModeChangeConfirmation(loadState.data, mode);
      if (pending) {
        setSaveFeedback(null);
        setConfirmation(pending);
        return;
      }
      void applyMode(mode);
    },
    [loadState, saving, applyMode],
  );

  const handleRequestRestoreInheritance = useCallback(() => {
    if (loadState.status !== "ready" || saving || loadState.data.own === null) return;
    setSaveFeedback(null);
    setConfirmation(getRestoreInheritanceConfirmation(loadState.data));
  }, [loadState, saving]);

  const handleConfirmPending = useCallback(() => {
    if (!confirmation || saving) return;
    if (confirmation.kind === "set_mode") {
      void applyMode(confirmation.mode);
    } else {
      void applyRestoreInheritance();
    }
  }, [confirmation, saving, applyMode, applyRestoreInheritance]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) resetTransientState();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <AccessSettingsView
          nodeName={nodeName}
          loadState={loadState}
          optimisticMode={optimisticMode}
          saving={saving}
          saveFeedback={saveFeedback}
          confirmation={confirmation}
          onRetry={() => {
            resetTransientState();
            retry();
          }}
          onSelectMode={handleSelectMode}
          onRequestRestoreInheritance={handleRequestRestoreInheritance}
          onConfirmPending={handleConfirmPending}
          onCancelPending={() => setConfirmation(null)}
        />
      </DialogContent>
    </Dialog>
  );
}
