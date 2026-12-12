import { Diamomd } from "@/components/icons/diamomd";
import { Button } from "@/components/ui/button";
import { describeOAuthCallbackError } from "@/lib/auth-errors";
import { SignUpForm } from "@/pages/(auth)/-components/signup-form";
import { SocialLogin } from "@/pages/(auth)/-components/social-login";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { AuthHeader } from "./-components/auth-header";
import { FormError } from "./-components/form-error";
import { isLocalPath } from "./-components/form-helpers";

interface SignUpSearch {
  redirect?: string;
  error?: string;
}

export const Route = createFileRoute("/(auth)/signup")({
  validateSearch: (search): SignUpSearch => ({
    ...(isLocalPath(search.redirect) ? { redirect: search.redirect } : {}),
    ...(typeof search.error === "string" && search.error ? { error: search.error } : {}),
  }),
  component: SignUpPage,
  head: () => ({ meta: [{ title: "Sign up | Diamo.md" }] }),
});

function SignUpPage() {
  const { redirect, error } = Route.useSearch();
  const navigate = useNavigate();
  const [stage, setStage] = useState<"idle" | "fading-out" | "success">("idle");

  useEffect(() => {
    if (stage === "fading-out") {
      const timer = setTimeout(() => {
        setStage("success");
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [stage]);

  if (stage === "success") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center gap-6 mb-22.5 text-center animate-in fade-in duration-500 motion-reduce:animate-none"
      >
        <header className="flex flex-col items-center gap-1 text-center">
          <Link to="/" className="mb-3">
            <Diamomd size={90} />
          </Link>
          <h1 className="text-2xl font-bold">Sign up complete.</h1>
          <p className="text-sm text-balance text-muted-foreground">Welcome to Diamo.md! Polish your gems.</p>
        </header>

        <Button onClick={() => void navigate({ to: "/" })} className="w-full">
          Continue to Diamo.md
        </Button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-6 mb-22.5 transition-opacity duration-500 ease-out motion-reduce:transition-none",
        stage === "fading-out" && "opacity-0 pointer-events-none",
      )}
    >
      <AuthHeader title="Sign up to DiamoMD" />
      <FormError message={error ? describeOAuthCallbackError(error) : undefined} />
      <SignUpForm onSuccess={() => setStage("fading-out")} />
      <SocialLogin mode="sign-up" redirectTo={redirect} />

      <p className="text-center text-sm leading-normal font-normal text-muted-foreground">
        Already have an account?{" "}
        <Link to="/signin" className="underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </div>
  );
}
