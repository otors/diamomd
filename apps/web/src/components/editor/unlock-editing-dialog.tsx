import { useEffect, useId, useRef, type FormEvent } from "react";
import { formatCountdown, useSecretUnlock, type UnlockFormError } from "@/app/hooks/use-secret-unlock";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { unlockByNodeId } from "@/lib/secret-unlock-api";

export interface UnlockEditingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodeId: string;
  onSuccess: () => void;
}

export interface UnlockEditingViewProps {
  secret: string;
  onSecretChange: (value: string) => void;
  submitting: boolean;
  error: UnlockFormError | null;
  secondsLeft: number;
  onSubmit: (event?: FormEvent) => void;
  onCancel: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function UnlockEditingView({
  secret,
  onSecretChange,
  submitting,
  error,
  secondsLeft,
  onSubmit,
  onCancel,
  inputRef,
}: UnlockEditingViewProps) {
  const inputId = useId();
  const errorId = useId();
  const lockedOut = secondsLeft > 0;

  const errorMessage =
    error?.kind === "invalid"
      ? "That secret didn't work."
      : error?.kind === "unavailable"
        ? "Couldn't check the secret right now. Please try again."
        : null;

  const attemptsHint =
    error?.kind === "invalid"
      ? error.remainingAttempts === 1
        ? "1 attempt left. Check the secret before trying again."
        : `${error.remainingAttempts} attempts left.`
      : null;

  if (lockedOut) {
    return (
      <div className="flex flex-col gap-5" role="status" aria-live="polite">
        <DialogHeader>
          <p className="text-xs font-semibold tracking-wider text-destructive uppercase">Editing paused</p>
          <DialogTitle className="text-2xl font-semibold tracking-tight">Try again later</DialogTitle>
          <DialogDescription>
            Too many incorrect attempts. You can try again in {formatCountdown(secondsLeft)}.
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">You can still read this note.</p>
        <Button type="button" className="w-full" onClick={onCancel}>
          Keep reading
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <DialogHeader>
        <p className="text-xs font-semibold tracking-wider text-primary uppercase">Edit access</p>
        <DialogTitle className="text-2xl font-semibold tracking-tight">Unlock editing</DialogTitle>
        <DialogDescription>
          Enter the editing secret shared with you. You can keep reading without it.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-2">
        <Label htmlFor={inputId}>Secret</Label>
        <Input
          ref={inputRef}
          id={inputId}
          type="password"
          autoComplete="off"
          placeholder="Enter the secret"
          value={secret}
          onChange={(event) => onSecretChange(event.target.value)}
          disabled={submitting}
          aria-invalid={error !== null}
          aria-describedby={errorMessage ? errorId : undefined}
        />
      </div>

      <div id={errorId} aria-live="polite" className="min-h-5 text-sm">
        {errorMessage ? (
          <div className="flex flex-col gap-1.5">
            <p className="text-destructive">{errorMessage}</p>
            {attemptsHint && <p className="text-foreground">{attemptsHint}</p>}
          </div>
        ) : (
          <p className="text-muted-foreground">
            Ask the person who shared the note if you don&apos;t have the editing secret.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <Button type="submit" className="w-full" disabled={submitting || secret.length === 0}>
          {submitting ? "Unlocking..." : error?.kind === "invalid" ? "Try again" : "Unlock editing"}
        </Button>
        <Button type="button" variant="secondary" className="w-full" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function UnlockEditingDialog({ open, onOpenChange, nodeId, onSuccess }: UnlockEditingDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const { secret, setSecret, clearSecret, submitting, error, secondsLeft, lockedOut, submit } = useSecretUnlock({
    active: open,
    resetKey: nodeId,
    onAttempt: (value, signal) =>
      unlockByNodeId({
        nodeId,
        secret: value,
        level: "write",
        signal,
      }),
    onSuccess: () => {
      onOpenChange(false);
      onSuccess();
    },
  });

  useEffect(() => {
    if (open && !lockedOut) {
      const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
      return () => window.cancelAnimationFrame(frame);
    }
  }, [open, lockedOut]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) clearSecret();
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <UnlockEditingView
          secret={secret}
          onSecretChange={setSecret}
          submitting={submitting}
          error={error}
          secondsLeft={secondsLeft}
          onSubmit={(event) => void submit(event)}
          onCancel={() => handleOpenChange(false)}
          inputRef={inputRef}
        />
      </DialogContent>
    </Dialog>
  );
}
