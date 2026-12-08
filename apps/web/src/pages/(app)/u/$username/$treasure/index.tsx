import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/u/$username/$treasure/")({
  head: ({ params }) => ({ meta: [{ title: `${params.treasure} | Diamo.md` }] }),
});
