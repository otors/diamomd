import { Diamomd } from "@/components/icons/diamomd";
import { SignInForm } from "@/pages/(auth)/-components/signin-form";
import { createFileRoute, Link } from "@tanstack/react-router";
import { SocialLogin } from "./-components/social-login";

export const Route = createFileRoute("/(auth)/signin")({
  component: LoginPage,
  head: () => ({ meta: [{ title: "Login | Diamo.md" }] }),
});

function LoginPage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col items-center gap-1 text-center">
        <Link to="/" className="mb-3">
          <Diamomd size={90} />
        </Link>
        <h1 className="text-2xl font-bold">Sign in to DiamoMD</h1>
      </header>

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
