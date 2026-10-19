import { Diamomd } from "@/components/icons/diamomd";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PasswordResetForm } from "./-components/password-reset-form";

export const Route = createFileRoute("/(auth)/password-reset")({
  component: PasswordResetPage,
  head: () => ({ meta: [{ title: "Password Reset | Diamo.md" }] }),
});

function PasswordResetPage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col items-center gap-1 text-center">
        <Link to="/" className="mb-3">
          <Diamomd size={90} />
        </Link>
        <h1 className="text-2xl font-bold">Reset your password</h1>
        <p className="text-sm text-balance text-muted-foreground">
          Enter your user account's verified email address and we will send you a password reset link.
        </p>
      </header>
      <PasswordResetForm />
    </div>
  );
}
