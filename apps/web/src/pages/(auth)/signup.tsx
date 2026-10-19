import { SignUpForm } from "@/pages/(auth)/-components/signup-form";
import { SocialLogin } from "@/pages/(auth)/-components/social-login";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AuthHeader } from "./-components/auth-header";

export const Route = createFileRoute("/(auth)/signup")({
  component: SignUpPage,
  head: () => ({ meta: [{ title: "Sign up | Diamo.md" }] }),
});

function SignUpPage() {
  return (
    <div className="flex flex-col gap-6 mb-22.5">
      <AuthHeader title="Sign up to DiamoMD" />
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
}
