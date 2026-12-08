import { createFileRoute } from "@tanstack/react-router";
import { noteTitle } from "@/lib/vault-path";
import { TreasureEditor } from "./-components/treasure-editor";

export const Route = createFileRoute("/(app)/u/$username/$treasure/$")({
  head: ({ params }) => ({ meta: [{ title: `${noteTitle(params._splat)} | Diamo.md` }] }),
  component: RouteComponent,
});

function RouteComponent() {
  const { _splat } = Route.useParams();
  return <TreasureEditor subPath={_splat ?? ""} />;
}
