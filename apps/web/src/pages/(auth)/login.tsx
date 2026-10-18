import LoginPage from "@/app/layouts/auth/LoginPage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(auth)/login")({
  component: LoginPage,
  head: () => ({ meta: [{ title: "Login | Diamo.md" }] }),
});
