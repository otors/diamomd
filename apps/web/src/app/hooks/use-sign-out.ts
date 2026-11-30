import { authClient } from "@/lib/auth-client";
import { describeAuthError, NETWORK_ERROR_MESSAGE } from "@/lib/auth-errors";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

export function useSignOut() {
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function signOut() {
    setPending(true);
    setError(undefined);
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setError(describeAuthError(result.error).message);
        return;
      }
      await navigate({ to: "/" });
    } catch {
      setError(NETWORK_ERROR_MESSAGE);
    } finally {
      setPending(false);
    }
  }

  return { signOut, pending, error };
}
