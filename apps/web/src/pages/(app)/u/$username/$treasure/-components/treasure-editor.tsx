import { getRouteApi, Navigate, useNavigate, useParams, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useOwnedSource } from "@/app/hooks/use-owned-source";
import { findNodeByPath } from "@/app/hooks/use-resolve-note";
import EditorPage from "@/app/layouts/EditorPage";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import { DEFAULT_NOTE } from "@/lib/vault-path";

const treasureRoute = getRouteApi("/(app)/u/$username/$treasure");

export function TreasureEditor() {
  const { username, treasure } = treasureRoute.useParams();
  const subPath = useParams({ strict: false })._splat ?? "";
  const load = treasureRoute.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();
  const retry = useCallback(() => void router.invalidate(), [router]);
  const source = useOwnedSource(load, retry, subPath);

  const vaultId = source.vault.vault?.id;
  const welcome = vaultId ? findNodeByPath(source.vault.nodes, vaultId, DEFAULT_NOTE) : null;
  const [welcomeFailedFor, setWelcomeFailedFor] = useState<string | null>(null);
  const createdWelcomeFor = useRef<string | null>(null);
  const mustCreateWelcome = !subPath && !welcome && !!vaultId && source.vault.canEdit && welcomeFailedFor !== vaultId;
  const { createNote } = source;

  useEffect(() => {
    if (!mustCreateWelcome || !vaultId || createdWelcomeFor.current === vaultId) return;
    createdWelcomeFor.current = vaultId;
    createNote(undefined, DEFAULT_NOTE).catch(() => setWelcomeFailedFor(vaultId));
  }, [mustCreateWelcome, vaultId, createNote]);

  if (!subPath && welcome && !welcome.isFolder) {
    return <Navigate to="/u/$username/$treasure/$" params={{ username, treasure, _splat: DEFAULT_NOTE }} replace />;
  }
  if (mustCreateWelcome) return null;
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
