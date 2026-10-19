import { SignInForm } from "@/pages/(auth)/-components/signin-form";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AuthHeader } from "./-components/auth-header";
import { SocialLogin } from "./-components/social-login";

export const Route = createFileRoute("/(auth)/signin")({
  component: LoginPage,
  head: () => ({ meta: [{ title: "Sign in | Diamo.md" }] }),
});

function LoginPage() {
  return (
    <div className="flex flex-col gap-6 mb-22.5">
      <AuthHeader title="Sign in to DiamoMD" />
      <SignInForm />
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
