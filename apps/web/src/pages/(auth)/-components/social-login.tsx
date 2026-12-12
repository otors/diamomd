import { useSocialProviders } from "@/app/hooks/use-social-providers";
import { GitHub } from "@/components/icons/github";
import { Google } from "@/components/icons/google";
import { Button } from "@/components/ui/button";
import { FieldSeparator } from "@/components/ui/field";
import { authClient } from "@/lib/auth-client";
import { describeAuthError, NETWORK_ERROR_MESSAGE } from "@/lib/auth-errors";
import { ChevronUp, Ellipsis, KeyRound } from "lucide-react";
import type React from "react";
import { useId, useState } from "react";
import { FormError } from "./form-error";
import { buildGoogleAuthPath, isLocalPath } from "./form-helpers";

const PROVIDERS: Record<string, { label: string; icon: React.ComponentType }> = {
  github: { label: "GitHub", icon: () => <GitHub size={24} /> },
  google: { label: "Google", icon: () => <Google /> },
};

function getMeta(id: string) {
  return PROVIDERS[id] ?? { label: id.charAt(0).toUpperCase() + id.slice(1), icon: KeyRound };
}

const FULL_MAX = 2;
const ROW_MAX = 5;
const COLLAPSED_COUNT = ROW_MAX - 1;

interface SocialLoginProps {
  mode: "sign-in" | "sign-up";
  redirectTo?: string | undefined;
}

export function SocialLogin({ mode, redirectTo }: SocialLoginProps) {
  const providers = useSocialProviders() ?? [];
  const [expanded, setExpanded] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);
  const gridId = useId();

  async function handleClick(provider: string) {
    setPending(provider);
    setErrorMessage(undefined);

    const origin = window.location.origin;
    const safeRedirect = isLocalPath(redirectTo) ? redirectTo : "/";
    const callbackURL = `${origin}${safeRedirect}`;
    const newUserCallbackURL = `${origin}${buildGoogleAuthPath(isLocalPath(redirectTo) ? redirectTo : undefined)}`;
    const errorCallbackURL = `${origin}${mode === "sign-in" ? "/signin" : "/signup"}`;

    try {
      const { error } = await authClient.signIn.social({
        provider,
        callbackURL,
        newUserCallbackURL,
        errorCallbackURL,
      });

      if (error) {
        setErrorMessage(describeAuthError(error).message);
        setPending(null);
      }
    } catch {
      setErrorMessage(NETWORK_ERROR_MESSAGE);
      setPending(null);
    }
  }

  const verb = mode === "sign-in" ? "Sign in" : "Sign up";
  const separator = <FieldSeparator>Or continue with</FieldSeparator>;

  if (providers.length === 0) return null;

  if (providers.length <= FULL_MAX) {
    return (
      <>
        {separator}
        <FormError message={errorMessage} />
        <div className="flex flex-col gap-3">
          {providers.map((id) => {
            const { label, icon: Icon } = getMeta(id);
            const isLoading = pending === id;
            return (
              <Button
                key={id}
                variant="outline"
                type="button"
                disabled={pending !== null}
                onClick={() => void handleClick(id)}
              >
                <Icon />
                {isLoading ? "Redirecting…" : `${verb} with ${label}`}
              </Button>
            );
          })}
        </div>
      </>
    );
  }

  const needsExpansion = providers.length > ROW_MAX;
  const visible = needsExpansion && !expanded ? providers.slice(0, COLLAPSED_COUNT) : providers;
  const cells = visible.length + (needsExpansion ? 1 : 0);

  return (
    <>
      {separator}
      <FormError message={errorMessage} />
      <div
        id={gridId}
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(${Math.min(cells, ROW_MAX)}, minmax(0, 1fr))` }}
      >
        {visible.map((id) => {
          const { label, icon: Icon } = getMeta(id);
          return (
            <Button
              key={id}
              variant="outline"
              size="icon"
              type="button"
              className="w-full"
              aria-label={`${verb} with ${label}`}
              title={label}
              disabled={pending !== null}
              onClick={() => void handleClick(id)}
            >
              <Icon />
            </Button>
          );
        })}
        {needsExpansion && (
          <Button
            variant="outline"
            size="icon"
            type="button"
            className="w-full"
            aria-expanded={expanded}
            aria-controls={gridId}
            aria-label={expanded ? "Show fewer providers" : "Show more providers"}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <ChevronUp size={24} /> : <Ellipsis size={24} />}
          </Button>
        )}
      </div>
    </>
  );
}
