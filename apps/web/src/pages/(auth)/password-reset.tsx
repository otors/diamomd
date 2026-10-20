import { createFileRoute } from "@tanstack/react-router";
import { AuthHeader } from "./-components/auth-header";
import { PasswordResetForm } from "./-components/password-reset-form";

export const Route = createFileRoute("/(auth)/password-reset")({
  component: PasswordResetPage,
  head: () => ({ meta: [{ title: "Password reset | Diamo.md" }] }),
});

function PasswordResetPage() {
  return (
    <div className="flex flex-col gap-6">
      <AuthHeader
        title="Reset your password"
        hint="Enter your user account's verified email address and we will send you a password reset link."
      />
      <PasswordResetForm />
    </div>
  );
}
