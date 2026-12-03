import type { UserProfileResponse } from "@diamomd/shared/users";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/notes-api";
import { getUserProfile } from "@/lib/users-api";

export type UserProfileState =
  | { status: "loading" }
  | { status: "ready"; profile: UserProfileResponse }
  | { status: "not_found" }
  | { status: "error"; message: string };

type Loaded = { key: string } & Exclude<UserProfileState, { status: "loading" }>;

export function useUserProfile(username: string): UserProfileState & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const requestKey = `${username}#${attempt}`;

  useEffect(() => {
    const controller = new AbortController();
    const key = requestKey;

    getUserProfile(username, controller.signal)
      .then((profile) => {
        if (!controller.signal.aborted) setLoaded({ key, status: "ready", profile });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) {
          setLoaded({ key, status: "not_found" });
        } else {
          setLoaded({ key, status: "error", message: "Couldn't load this profile. Try again in a moment." });
        }
      });

    return () => controller.abort();
  }, [username, requestKey]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  if (!loaded || loaded.key !== requestKey) return { status: "loading", retry };
  return { ...loaded, retry };
}
