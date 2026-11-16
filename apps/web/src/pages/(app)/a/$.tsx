import EditorPage from "@/app/layouts/EditorPage";
import { useAnonymousNote } from "@/app/hooks/use-anonymous-note";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/a/$")({
  head: ({ params }) => ({ meta: [{ title: `${noteTitle(params._splat)} | Diamo.md` }] }),
  component: RouteComponent,
});

function noteTitle(splat?: string) {
  return splat?.split("/").filter(Boolean).at(-1) ?? "Untitled";
}

function RouteComponent() {
  const { _splat } = Route.useParams();
  const anonymousNote = useAnonymousNote({ enabled: true, pathKey: _splat! });
  // The editor copies the loaded text into its initial state, so it must be remounted
  // when the note arrives (and when the path changes).
  const editorKey = anonymousNote.load.status === "ready" ? anonymousNote.load.note.id : anonymousNote.load.status;

  return <EditorPage key={editorKey} notePath={_splat!} anonymousNote={anonymousNote} />;
}
