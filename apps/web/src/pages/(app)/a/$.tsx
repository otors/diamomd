import EditorPage from "@/app/layouts/EditorPage";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import { ANONYMOUS_DEFAULT_NOTE, useAnonymousSource } from "@/app/hooks/use-anonymous-source";
import { noteTitle, splitVaultPath } from "@/lib/vault-path";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/a/$")({
  beforeLoad: ({ params }) => {
    const { root, subPath } = splitVaultPath(params._splat);
    if (root && !subPath) {
      throw redirect({
        to: "/a/$",
        params: { _splat: `${root}/${ANONYMOUS_DEFAULT_NOTE}` },
        replace: true,
      });
    }
  },
  head: ({ params }) => ({ meta: [{ title: `${noteTitle(params._splat)} | Diamo.md` }] }),
  component: RouteComponent,
});

function RouteComponent() {
  const { _splat } = Route.useParams();
  const navigate = useNavigate();
  const { root, subPath } = splitVaultPath(_splat);
  const source = useAnonymousSource(root, subPath);

  if (source.vault.status === "not_found" || source.note.load.status === "not_found") return <NotFoundPage />;

  return (
    <EditorPage
      key={root}
      notePath={_splat ?? ""}
      activeFilePath={subPath}
      onNavigateNote={(nextSubPath, options) => {
        if (!root || nextSubPath === subPath) return;
        const splat = nextSubPath ? `${root}/${nextSubPath}` : root;
        return navigate({ to: "/a/$", params: { _splat: splat }, replace: options?.replace });
      }}
      source={source}
    />
  );
}
