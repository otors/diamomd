import EditorPage from "@/app/layouts/EditorPage";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import { useOwnedSource } from "@/app/hooks/use-owned-source";
import { noteTitle, splitVaultPath } from "@/lib/vault-path";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/u/$username/$")({
  head: ({ params }) => ({ meta: [{ title: `${noteTitle(params._splat)} | Diamo.md` }] }),
  component: RouteComponent,
});

function RouteComponent() {
  const { username, _splat } = Route.useParams();
  const navigate = useNavigate();
  const { root, subPath } = splitVaultPath(_splat);
  const source = useOwnedSource(username, root, subPath);

  if (source.vault.status === "not_found" || source.note.load.status === "not_found") return <NotFoundPage />;

  return (
    <EditorPage
      key={`${username}/${root}`}
      username={username}
      notePath={_splat ?? ""}
      activeFilePath={subPath}
      onNavigateNote={(nextSubPath, options) => {
        if (!root || nextSubPath === subPath) return;
        const splat = nextSubPath ? `${root}/${nextSubPath}` : root;
        void navigate({ to: "/u/$username/$", params: { username, _splat: splat }, replace: options?.replace });
      }}
      source={source}
    />
  );
}
