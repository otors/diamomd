import { createFileRoute } from "@tanstack/react-router";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";

export const Route = createFileRoute("/(app)/a/")({
  component: NotFoundPage,
});
