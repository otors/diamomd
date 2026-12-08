import { createFileRoute } from "@tanstack/react-router";
import { TreasureEditor } from "./-components/treasure-editor";

export const Route = createFileRoute("/(app)/u/$username/$treasure/")({
  head: ({ params }) => ({ meta: [{ title: `${params.treasure} | Diamo.md` }] }),
  component: () => <TreasureEditor subPath="" />,
});
