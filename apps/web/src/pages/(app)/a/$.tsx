import EditorPage from "@/app/layouts/EditorPage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/a/$")({
  component: RouteComponent,
});

function RouteComponent() {
  const { _splat } = Route.useParams();
  return <EditorPage noteName={_splat!} />;
}
