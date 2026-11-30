import { SignInForm } from "@/pages/(auth)/-components/signin-form";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AuthHeader } from "./-components/auth-header";
import { SocialLogin } from "./-components/social-login";

interface SignInSearch {
  redirect?: string;
}

// Only same-origin paths: "//host" and "/\host" would leave the site.
function isLocalPath(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/") && !/^\/[/\\]/.test(value);
}

export const Route = createFileRoute("/(auth)/signin")({
  validateSearch: (search): SignInSearch => (isLocalPath(search.redirect) ? { redirect: search.redirect } : {}),
  component: LoginPage,
  head: () => ({ meta: [{ title: "Sign in | Diamo.md" }] }),
});

function LoginPage() {
  const { redirect } = Route.useSearch();

  return (
    <div className="flex flex-col gap-6 mb-22.5">
      <AuthHeader title="Sign in to DiamoMD" />
      <SignInForm redirectTo={redirect} />
      <SocialLogin mode="sign-in" />

      <p className="text-center text-sm leading-normal font-normal text-muted-foreground">
        Don&apos;t have an account?{" "}
        <Link to="/signup" className="underline underline-offset-4">
          Sign up
        </Link>
      </p>
    </div>
  );
}
