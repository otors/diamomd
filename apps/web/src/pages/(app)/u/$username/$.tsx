import EditorPage from "@/app/layouts/EditorPage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/u/$username/$")({
  head: ({ params }) => ({ meta: [{ title: `${noteTitle(params._splat)} | Diamo.md` }] }),
  component: RouteComponent,
});

function noteTitle(splat?: string) {
  return splat?.split("/").filter(Boolean).at(-1) ?? "Untitled";
}

function RouteComponent() {
  const { username, _splat } = Route.useParams();
  return <EditorPage notePath={_splat!} username={username} />;
}
