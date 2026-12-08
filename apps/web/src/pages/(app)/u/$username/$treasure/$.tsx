import { createFileRoute } from "@tanstack/react-router";
import { noteTitle } from "@/lib/vault-path";

export const Route = createFileRoute("/(app)/u/$username/$treasure/$")({
  head: ({ params }) => ({ meta: [{ title: `${noteTitle(params._splat)} | Diamo.md` }] }),
});
