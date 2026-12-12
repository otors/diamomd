import { useEffect, useId, useRef, type FormEvent } from "react";
import { formatCountdown, useSecretUnlock, type UnlockFormError } from "@/app/hooks/use-secret-unlock";
import { MainHeader } from "@/components/main-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { unlockByPath } from "@/lib/secret-unlock-api";

export interface SecretPromptProps {
  username: string;
  treasure: string;
  subPath: string;
  onSuccess: () => void;
  onGoBack: () => void;
}

export interface SecretPromptViewProps {
  secret: string;
  onSecretChange: (value: string) => void;
  submitting: boolean;
  error: UnlockFormError | null;
  secondsLeft: number;
  onSubmit: (event?: FormEvent) => void;
  onGoBack: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function SecretPromptView({
  secret,
  onSecretChange,
  submitting,
  error,
  secondsLeft,
  onSubmit,
  onGoBack,
  inputRef,
}: SecretPromptViewProps) {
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

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <MainHeader />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 shadow-sm">
          {lockedOut ? (
            <div className="flex flex-col gap-5" role="status" aria-live="polite">
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold tracking-wider text-destructive uppercase">Please wait</p>
                <h1 className="text-2xl font-semibold tracking-tight">Try again later</h1>
                <p className="text-sm text-muted-foreground">
                  Too many incorrect attempts. You can try again in {formatCountdown(secondsLeft)}.
                </p>
              </div>
              <p className="text-sm text-muted-foreground">You can leave this page and come back later.</p>
              <Button type="button" variant="secondary" className="w-full" onClick={onGoBack}>
                Go back
              </Button>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold tracking-wider text-primary uppercase">Note access</p>
                <h1 className="text-2xl font-semibold tracking-tight">Enter the secret</h1>
                <p className="text-sm text-muted-foreground">Enter the secret shared with you to open this note.</p>
              </div>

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
                    Ask the person who shared the link if you don&apos;t have the secret.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2.5">
                <Button type="submit" className="w-full" disabled={submitting || secret.length === 0}>
                  {submitting ? "Opening..." : error?.kind === "invalid" ? "Try again" : "Open note"}
                </Button>
                <Button type="button" variant="secondary" className="w-full" onClick={onGoBack} disabled={submitting}>
                  Go back
                </Button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

export function SecretPrompt({ username, treasure, subPath, onSuccess, onGoBack }: SecretPromptProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const resetKey = `${username}/${treasure}/${subPath}`;

  const { secret, setSecret, submitting, error, secondsLeft, lockedOut, submit } = useSecretUnlock({
    resetKey,
    onAttempt: (value, signal) =>
      unlockByPath({
        username,
        treasure,
        path: subPath || undefined,
        secret: value,
        signal,
      }),
    onSuccess,
  });

  useEffect(() => {
    if (!lockedOut) inputRef.current?.focus();
  }, [lockedOut, resetKey]);

  return (
    <SecretPromptView
      secret={secret}
      onSecretChange={setSecret}
      submitting={submitting}
      error={error}
      secondsLeft={secondsLeft}
      onSubmit={(event) => void submit(event)}
      onGoBack={onGoBack}
      inputRef={inputRef}
    />
  );
}
