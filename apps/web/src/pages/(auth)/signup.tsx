import { Diamomd } from "@/components/icons/diamomd";
import { SignUpForm } from "@/pages/(auth)/-components/signup-form";
import { SocialLogin } from "@/pages/(auth)/-components/social-login";
import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/(auth)/signup")({
  component: SignUpPage,
  head: () => ({ meta: [{ title: "Sign up | Diamo.md" }] }),
});

function SignUpPage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col items-center gap-1 text-center">
        <Link to="/" className="mb-3">
          <Diamomd size={90} />
        </Link>
        <h1 className="text-2xl font-bold">Sign up to DiamoMD</h1>
      </header>

      <SignUpForm />

      <SocialLogin mode="sign-up" />

      <p className="text-center text-sm leading-normal font-normal text-muted-foreground">
        Already have an account?{" "}
        <Link to="/signin" className="underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </div>
  );

  return <SignUpForm />;
}
