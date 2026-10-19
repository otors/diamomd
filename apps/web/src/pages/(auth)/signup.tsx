import SignupPage from "@/app/layouts/auth/SignupPage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(auth)/signup")({
  component: SignupPage,
  head: () => ({ meta: [{ title: "Sign up | Diamo.md" }] }),
});
