import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { UnlockAttemptResult } from "@/lib/secret-unlock-api";

export type UnlockFormError = { kind: "invalid"; remainingAttempts: number } | { kind: "unavailable" };

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(1, Math.ceil(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  if (minutes === 0) return `${seconds}s`;
  if (seconds === 0) return `${minutes}m`;
  return `${minutes}m ${seconds}s`;
}

export function useSecretUnlock({
  active = true,
  resetKey,
  onAttempt,
  onSuccess,
}: {
  active?: boolean;
  resetKey?: string;
  onAttempt: (secret: string, signal: AbortSignal) => Promise<UnlockAttemptResult>;
  onSuccess: () => void;
}) {
  const scopeKey = `${active ? "open" : "closed"}:${resetKey ?? ""}`;
  const [trackedScope, setTrackedScope] = useState(scopeKey);
  const [secret, setSecret] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<UnlockFormError | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  if (trackedScope !== scopeKey) {
    setTrackedScope(scopeKey);
    setSecret("");
    setSubmitting(false);
    setError(null);
    setSecondsLeft(0);
  }

  const clearSecret = useCallback(() => {
    setSecret("");
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [scopeKey]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((current) => (current <= 1 ? 0 : current - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  const submit = useCallback(
    async (event?: FormEvent) => {
      event?.preventDefault();
      if (submitting || secondsLeft > 0 || secret.length === 0) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setSubmitting(true);
      setError(null);
      const attemptSecret = secret;

      try {
        const result = await onAttempt(attemptSecret, controller.signal);
        if (controller.signal.aborted) return;

        if (result.status === "ok") {
          setSecret("");
          setError(null);
          setSecondsLeft(0);
          onSuccess();
          return;
        }

        if (result.status === "invalid") {
          setError({ kind: "invalid", remainingAttempts: result.remainingAttempts });
          return;
        }

        if (result.status === "rate_limited") {
          setError(null);
          setSecondsLeft(result.retryAfterSeconds);
          return;
        }

        setError({ kind: "unavailable" });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError({ kind: "unavailable" });
      } finally {
        if (!controller.signal.aborted) {
          setSubmitting(false);
        }
      }
    },
    [onAttempt, onSuccess, secondsLeft, secret, submitting],
  );

  return {
    secret,
    setSecret,
    clearSecret,
    submitting,
    error,
    secondsLeft,
    lockedOut: secondsLeft > 0,
    submit,
  };
}
