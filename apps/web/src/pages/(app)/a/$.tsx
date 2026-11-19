import EditorPage from "@/app/layouts/EditorPage";
import { useAnonymousNote } from "@/app/hooks/use-anonymous-note";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";

const DEFAULT_FILE_PATH = "Welcome";

function splitAnonymousPath(splat = "") {
  const slashIndex = splat.indexOf("/");
  if (slashIndex === -1) return { root: splat, subPath: "" };
  return { root: splat.slice(0, slashIndex), subPath: splat.slice(slashIndex + 1) };
}

export const Route = createFileRoute("/(app)/a/$")({
  beforeLoad: ({ params }) => {
    const { root, subPath } = splitAnonymousPath(params._splat);
    if (root && !subPath) {
      throw redirect({
        to: "/a/$",
        params: { _splat: `${root}/${DEFAULT_FILE_PATH}` },
        replace: true,
      });
    }
  },
  head: ({ params }) => ({ meta: [{ title: `${noteTitle(params._splat)} | Diamo.md` }] }),
  component: RouteComponent,
});

function noteTitle(splat?: string) {
  return splat?.split("/").filter(Boolean).at(-1) ?? "Untitled";
}

function RouteComponent() {
  const { _splat } = Route.useParams();
  const navigate = useNavigate();
  const { root, subPath } = splitAnonymousPath(_splat);
  const anonymousNote = useAnonymousNote({ enabled: Boolean(subPath), pathKey: _splat ?? "" });

  return (
    <EditorPage
      key={root}
      notePath={_splat ?? ""}
      activeFilePath={subPath}
      onNavigateNote={(nextSubPath) => {
        if (!root || !nextSubPath || nextSubPath === subPath) return;
        void navigate({ to: "/a/$", params: { _splat: `${root}/${nextSubPath}` } });
      }}
      anonymousNote={anonymousNote}
    />
  );
}
