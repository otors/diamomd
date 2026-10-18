import ResetPasswordPage from "@/app/layouts/auth/PasswordResetPage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(auth)/password-reset")({
  component: ResetPasswordPage,
  head: () => ({ meta: [{ title: "Password Reset | Diamo.md" }] }),
});
