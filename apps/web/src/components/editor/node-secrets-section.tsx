import {
  setNodeSecretBodySchema,
  type AccessMode,
  type NodeAccessSettingsResponse,
  type SecretLevel,
} from "@diamomd/shared/vaults";
import { ShieldAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setNodeAccessSecret, removeNodeAccessSecret } from "@/lib/nodes-api";
import { ApiError } from "@/lib/notes-api";
import { cn } from "@/lib/utils";
import { getModeRuleEffects } from "./effective-access-panel";

export type SecretAction =
  { kind: "set"; level: SecretLevel } | { kind: "replace"; level: SecretLevel } | { kind: "clear"; level: SecretLevel };

export type SecretValidationResult =
  { ok: true; secret: string } | { ok: false; field: "secret" | "confirm"; message: string };

export { getModeRuleEffects as getSecretEffects };

export function validateSecretPair(secret: string, confirmSecret: string): SecretValidationResult {
  if (secret.length === 0) {
    return { ok: false, field: "secret", message: "Enter a secret." };
  }

  const parsed = setNodeSecretBodySchema.safeParse({ secret });
  if (!parsed.success) {
    return {
      ok: false,
      field: "secret",
      message: parsed.error.issues[0]?.message ?? "Enter a valid secret.",
    };
  }

  if (secret !== confirmSecret) {
    return { ok: false, field: "confirm", message: "Secrets don't match." };
  }

  return { ok: true, secret };
}

export function describeSecretError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status < 500 && error.message) return error.message;
  return fallback;
}

const SECRET_LABELS: Record<SecretLevel, { title: string; noun: string }> = {
  read: { title: "Read secret", noun: "read" },
  write: { title: "Edit secret", noun: "edit" },
};

export type NodeSecretsViewProps = {
  settings: NodeAccessSettingsResponse;
  activeMode: AccessMode;
  disabled: boolean;
  activeAction: SecretAction | null;
  secretInput: string;
  confirmInput: string;
  fieldError: { field: "secret" | "confirm" | "form"; message: string } | null;
  submitting: boolean;
  onStartAction: (action: SecretAction) => void;
  onCancelAction: () => void;
  onSecretInputChange: (value: string) => void;
  onConfirmInputChange: (value: string) => void;
  onSubmitSetOrReplace: () => void;
  onConfirmClear: () => void;
};

export function NodeSecretsView({
  settings,
  activeMode,
  disabled,
  activeAction,
  secretInput,
  confirmInput,
  fieldError,
  submitting,
  onStartAction,
  onCancelAction,
  onSecretInputChange,
  onConfirmInputChange,
  onSubmitSetOrReplace,
  onConfirmClear,
}: NodeSecretsViewProps) {
  const isOwnSettings = settings.own !== null;
  const displayedSecrets = (settings.own ?? settings.effective).secrets;
  const effects = getModeRuleEffects(activeMode);
  const busy = disabled || submitting;

  const subtitle = isOwnSettings
    ? activeMode === "public_write"
      ? "Stored · inactive while public read-write"
      : "Only status is visible. Values are never retrievable."
    : settings.governingNode
      ? `Inherited from ${settings.governingNode.displayName} · read-only`
      : "Default settings · choose a mode above to add secrets";

  const rows = [
    { level: "read" as const, isSet: displayedSecrets.read, active: effects.readActive },
    { level: "write" as const, isSet: displayedSecrets.write, active: effects.writeActive },
  ];

  return (
    <section
      aria-label="Secrets"
      className="flex h-full min-w-0 flex-col justify-between gap-3.5 rounded-xl border border-border bg-card p-5"
    >
      <div className="flex flex-col gap-3.5">
        <div>
          <h3 className="text-base font-semibold">Secrets</h3>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>

        {activeAction?.kind === "clear" ? (
          <div
            role="alertdialog"
            aria-label={`Clear ${SECRET_LABELS[activeAction.level].noun} secret?`}
            className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-3"
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              <div className="flex flex-col gap-1">
                <p className="text-sm font-semibold">Clear {SECRET_LABELS[activeAction.level].noun} secret?</p>
                <p className="text-xs text-muted-foreground">
                  Anyone relying on this secret will lose access. Other access rules stay unchanged.
                </p>
              </div>
            </div>
            {fieldError?.field === "form" && (
              <p role="alert" className="text-xs text-destructive">
                {fieldError.message}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancelAction}>
                Keep secret
              </Button>
              <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={onConfirmClear}>
                {submitting ? "Clearing…" : "Clear secret"}
              </Button>
            </div>
          </div>
        ) : activeAction ? (
          <form
            className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              onSubmitSetOrReplace();
            }}
          >
            <div className="flex flex-col gap-1">
              <p className="text-sm font-semibold">
                {activeAction.kind === "replace" ? "Replace" : "Set"} {SECRET_LABELS[activeAction.level].noun} secret
              </p>
              <p className="text-xs text-muted-foreground">
                {activeAction.kind === "replace"
                  ? "Anyone relying on the current secret will lose access once it is replaced."
                  : "Create a secret to grant access without an account."}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`new-secret-${activeAction.level}`}>
                  New {SECRET_LABELS[activeAction.level].noun} secret
                </Label>
                <span className="text-xs text-muted-foreground">Required</span>
              </div>
              <Input
                id={`new-secret-${activeAction.level}`}
                type="password"
                autoComplete="new-password"
                value={secretInput}
                onChange={(event) => onSecretInputChange(event.target.value)}
                aria-invalid={fieldError?.field === "secret"}
                disabled={busy}
              />
              {fieldError?.field === "secret" && (
                <p role="alert" className="text-xs text-destructive">
                  {fieldError.message}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`confirm-secret-${activeAction.level}`}>Confirm new secret</Label>
                <span className="text-xs text-muted-foreground">Required</span>
              </div>
              <Input
                id={`confirm-secret-${activeAction.level}`}
                type="password"
                autoComplete="new-password"
                value={confirmInput}
                onChange={(event) => onConfirmInputChange(event.target.value)}
                aria-invalid={fieldError?.field === "confirm"}
                disabled={busy}
              />
              {fieldError?.field === "confirm" && (
                <p role="alert" className="text-xs text-destructive">
                  {fieldError.message}
                </p>
              )}
            </div>

            {fieldError?.field === "form" && (
              <p role="alert" className="text-xs text-destructive">
                {fieldError.message}
              </p>
            )}

            <p className="text-xs text-muted-foreground">New input is masked. No existing value is loaded.</p>

            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancelAction}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {submitting ? "Saving…" : activeAction.kind === "replace" ? "Replace secret" : "Set secret"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-2.5">
            {rows.map((row) => {
              const label = SECRET_LABELS[row.level];
              return (
                <div
                  key={row.level}
                  className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-1 text-sm"
                >
                  <span className={cn("font-medium", !row.active && "text-muted-foreground")}>{label.title}</span>
                  <span className={cn("text-xs", row.isSet ? "font-medium text-success" : "text-muted-foreground")}>
                    {row.isSet ? "Set" : "Not set"}
                  </span>

                  {isOwnSettings ? (
                    <div className="flex items-center justify-end gap-1.5">
                      {row.active ? (
                        row.isSet ? (
                          <>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              className="h-auto px-1 py-0.5 text-sidebar-primary hover:bg-transparent hover:underline"
                              disabled={busy}
                              onClick={() => onStartAction({ kind: "replace", level: row.level })}
                            >
                              Replace
                            </Button>
                            <span aria-hidden className="text-xs text-muted-foreground">
                              ·
                            </span>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              className="h-auto px-1 py-0.5 text-sidebar-primary hover:bg-transparent hover:underline"
                              disabled={busy}
                              onClick={() => onStartAction({ kind: "clear", level: row.level })}
                            >
                              Clear
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            className="h-auto px-1 py-0.5 text-sidebar-primary hover:bg-transparent hover:underline"
                            disabled={busy}
                            onClick={() => onStartAction({ kind: "set", level: row.level })}
                          >
                            Set secret
                          </Button>
                        )
                      ) : (
                        <>
                          <span className="text-xs text-sidebar-primary">Not required</span>
                          {row.isSet && (
                            <>
                              <span aria-hidden className="text-xs text-muted-foreground">
                                ·
                              </span>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                className="h-auto px-1 py-0.5 text-sidebar-primary hover:bg-transparent hover:underline"
                                disabled={busy}
                                onClick={() => onStartAction({ kind: "clear", level: row.level })}
                              >
                                Clear
                              </Button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <span />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {activeMode === "public_read"
          ? "Public reading never requires a read secret."
          : "A stored hash is not a recoverable secret."}
      </p>
    </section>
  );
}

export function NodeSecretsSection({
  nodeId,
  settings,
  activeMode,
  disabled,
  onRefresh,
  onMutationSuccess,
  onSavedFeedback,
}: {
  nodeId: string;
  settings: NodeAccessSettingsResponse;
  activeMode: AccessMode;
  disabled: boolean;
  onRefresh: () => Promise<boolean>;
  onMutationSuccess?: () => void;
  onSavedFeedback: () => void;
}) {
  const [activeAction, setActiveAction] = useState<SecretAction | null>(null);
  const [secretInput, setSecretInput] = useState("");
  const [confirmInput, setConfirmInput] = useState("");
  const [fieldError, setFieldError] = useState<{ field: "secret" | "confirm" | "form"; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearInputsAndAction = () => {
    setActiveAction(null);
    setSecretInput("");
    setConfirmInput("");
    setFieldError(null);
  };

  const handleSubmitSetOrReplace = async () => {
    if (!activeAction || activeAction.kind === "clear" || submitting || disabled) return;

    const validation = validateSecretPair(secretInput, confirmInput);
    if (!validation.ok) {
      setFieldError({ field: validation.field, message: validation.message });
      return;
    }

    setFieldError(null);
    setSubmitting(true);
    try {
      await setNodeAccessSecret(nodeId, activeAction.level, validation.secret);
      onMutationSuccess?.();
      if (!mountedRef.current) return;
      clearInputsAndAction();
      const refreshed = await onRefresh();
      if (mountedRef.current && refreshed) onSavedFeedback();
    } catch (error) {
      if (!mountedRef.current) return;
      setFieldError({
        field: "form",
        message: describeSecretError(error, "Couldn't save the secret. Try again."),
      });
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  const handleConfirmClear = async () => {
    if (!activeAction || activeAction.kind !== "clear" || submitting || disabled) return;

    setFieldError(null);
    setSubmitting(true);
    try {
      await removeNodeAccessSecret(nodeId, activeAction.level);
      onMutationSuccess?.();
      if (!mountedRef.current) return;
      clearInputsAndAction();
      const refreshed = await onRefresh();
      if (mountedRef.current && refreshed) onSavedFeedback();
    } catch (error) {
      if (!mountedRef.current) return;
      setFieldError({
        field: "form",
        message: describeSecretError(error, "Couldn't clear the secret. Try again."),
      });
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  return (
    <NodeSecretsView
      settings={settings}
      activeMode={activeMode}
      disabled={disabled}
      activeAction={activeAction}
      secretInput={secretInput}
      confirmInput={confirmInput}
      fieldError={fieldError}
      submitting={submitting}
      onStartAction={(action) => {
        setSecretInput("");
        setConfirmInput("");
        setFieldError(null);
        setActiveAction(action);
      }}
      onCancelAction={clearInputsAndAction}
      onSecretInputChange={(value) => {
        setSecretInput(value);
        if (fieldError) setFieldError(null);
      }}
      onConfirmInputChange={(value) => {
        setConfirmInput(value);
        if (fieldError) setFieldError(null);
      }}
      onSubmitSetOrReplace={() => void handleSubmitSetOrReplace()}
      onConfirmClear={() => void handleConfirmClear()}
    />
  );
}
