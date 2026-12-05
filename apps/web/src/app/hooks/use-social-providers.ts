import { useEffect, useState } from "react";
import { getSocialProviders } from "@/lib/auth-providers-api";

export function useSocialProviders(): string[] | null {
  const [providers, setProviders] = useState<string[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    getSocialProviders(controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setProviders(response.providers);
      })
      .catch(() => {});

    return () => controller.abort();
  }, []);

  return providers;
}
