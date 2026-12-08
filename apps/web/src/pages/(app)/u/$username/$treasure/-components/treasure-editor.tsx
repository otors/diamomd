import { getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback } from "react";
import { useOwnedSource } from "@/app/hooks/use-owned-source";
import EditorPage from "@/app/layouts/EditorPage";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";

const treasureRoute = getRouteApi("/(app)/u/$username/$treasure");

export function TreasureEditor({ subPath }: { subPath: string }) {
  const { username, treasure } = treasureRoute.useParams();
  const load = treasureRoute.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();
  const retry = useCallback(() => void router.invalidate(), [router]);
  const source = useOwnedSource(load, retry, subPath);

  if (source.note.load.status === "not_found") return <NotFoundPage />;

  return (
    <EditorPage
      key={`${username}/${treasure}`}
      username={username}
      notePath={subPath ? `${treasure}/${subPath}` : treasure}
      activeFilePath={subPath}
      onNavigateNote={(nextSubPath, options) => {
        if (nextSubPath === subPath) return;
        return nextSubPath
          ? navigate({
              to: "/u/$username/$treasure/$",
              params: { username, treasure, _splat: nextSubPath },
              replace: options?.replace,
            })
          : navigate({ to: "/u/$username/$treasure", params: { username, treasure }, replace: options?.replace });
      }}
      source={source}
    />
  );
}
