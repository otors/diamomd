import { describeOAuthCallbackError } from "@/lib/auth-errors";
import { SignInForm } from "@/pages/(auth)/-components/signin-form";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AuthHeader } from "./-components/auth-header";
import { FormError } from "./-components/form-error";
import { isLocalPath } from "./-components/form-helpers";
import { SocialLogin } from "./-components/social-login";

interface SignInSearch {
  redirect?: string;
  error?: string;
}

export const Route = createFileRoute("/(auth)/signin")({
  validateSearch: (search): SignInSearch => ({
    ...(isLocalPath(search.redirect) ? { redirect: search.redirect } : {}),
    ...(typeof search.error === "string" && search.error ? { error: search.error } : {}),
  }),
  component: LoginPage,
  head: () => ({ meta: [{ title: "Sign in | Diamo.md" }] }),
});

function LoginPage() {
  const { redirect, error } = Route.useSearch();

  return (
    <div className="flex flex-col gap-6 mb-22.5">
      <AuthHeader title="Sign in to DiamoMD" />
      <FormError message={error ? describeOAuthCallbackError(error) : undefined} />
      <SignInForm redirectTo={redirect} />
      <SocialLogin mode="sign-in" redirectTo={redirect} />

      <p className="text-center text-sm leading-normal font-normal text-muted-foreground">
        Don&apos;t have an account?{" "}
        <Link to="/signup" className="underline underline-offset-4">
          Sign up
        </Link>
      </p>
    </div>
  );
}
