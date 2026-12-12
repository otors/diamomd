import { getRouteApi, Navigate, useNavigate, useParams, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useOwnedSource } from "@/app/hooks/use-owned-source";
import { findNodeByPath } from "@/app/hooks/use-resolve-note";
import EditorPage from "@/app/layouts/EditorPage";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import { SecretPrompt } from "@/components/editor/secret-prompt";
import { UnlockEditingDialog } from "@/components/editor/unlock-editing-dialog";
import { DEFAULT_NOTE } from "@/lib/vault-path";

const treasureRoute = getRouteApi("/(app)/u/$username/$treasure");

export function TreasureEditor() {
  const { username, treasure } = treasureRoute.useParams();
  const subPath = useParams({ strict: false })._splat ?? "";
  const load = treasureRoute.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();
  const retry = useCallback(() => void router.invalidate(), [router]);
  const source = useOwnedSource(load, retry, subPath, { username, treasure });

  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [notice, setNotice] = useState<"note_opened" | "editing_unlocked" | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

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

  if (source.locked) {
    return (
      <SecretPrompt
        username={username}
        treasure={treasure}
        subPath={subPath}
        onSuccess={() => {
          setNotice("note_opened");
          source.refreshPath();
        }}
        onGoBack={() => void navigate({ to: "/u/$username", params: { username } })}
      />
    );
  }

  if (!subPath && welcome && !welcome.isFolder) {
    return <Navigate to="/u/$username/$treasure/$" params={{ username, treasure, _splat: DEFAULT_NOTE }} replace />;
  }
  if (mustCreateWelcome) return null;
  if (source.note.load.status === "not_found") return <NotFoundPage />;

  const canUnlockEditing =
    !source.isOwner && source.pathAccess?.level === "read" && source.pathAccess.canRaiseWithSecret;

  return (
    <>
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
        onUnlockEditing={canUnlockEditing ? () => setUnlockDialogOpen(true) : undefined}
        source={source}
      />

      {canUnlockEditing && source.pathAccess && (
        <UnlockEditingDialog
          open={unlockDialogOpen}
          onOpenChange={setUnlockDialogOpen}
          nodeId={source.pathAccess.nodeId}
          onSuccess={() => {
            setNotice("editing_unlocked");
            source.refreshPath();
            // TODO(Etapa 6): reconnect WebSocket without full reload once R8/sync unlock is wired.
          }}
        />
      )}

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-6 bottom-6 z-50 rounded-lg border border-border bg-card px-4 py-3 shadow-md"
        >
          <p className="text-sm font-medium text-emerald-500">
            {notice === "note_opened" ? "Note opened" : "Editing unlocked"}
          </p>
          <p className="text-xs text-muted-foreground">
            {notice === "note_opened" ? "You can now read this note." : "You can now edit this note."}
          </p>
        </div>
      )}
    </>
  );
}
