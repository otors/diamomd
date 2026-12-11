import { normalizeUsername } from "@diamomd/shared/auth";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import { AccessSettingsPage, resolveBackToNoteTarget } from "@/components/editor/access-settings-page";
import { authClient } from "@/lib/auth-client";

type AccessSearch = {
  from?: string;
};

function parseAccessSearch(search: Record<string, unknown>): AccessSearch {
  return {
    from: typeof search.from === "string" ? search.from : undefined,
  };
}

export const Route = createFileRoute("/(app)/access/$username/$nodeId")({
  validateSearch: parseAccessSearch,
  component: NodeAccessRoute,
  head: () => ({ meta: [{ title: "Sharing & access | Diamo.md" }] }),
});

function NodeAccessRoute() {
  const { username, nodeId } = Route.useParams();
  const { from } = Route.useSearch();
  const navigate = useNavigate();
  const session = authClient.useSession();

  if (session.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  const viewerUsername = session.data?.user?.username;
  const isOwner = Boolean(viewerUsername && normalizeUsername(viewerUsername) === normalizeUsername(username));
  if (!isOwner) return <NotFoundPage />;

  const handleSelectNode = (nextNodeId: string) => {
    if (nextNodeId === nodeId) return;
    void navigate({
      to: "/access/$username/$nodeId",
      params: { username, nodeId: nextNodeId },
      search: from ? { from } : {},
    });
  };

  const handleBackToNote = (treasureName: string | null) => {
    void navigate({ to: resolveBackToNoteTarget({ from, username, treasureName }) });
  };

  return (
    <AccessSettingsPage
      nodeId={nodeId}
      isOwner={isOwner}
      onSelectNode={handleSelectNode}
      onBackToNote={handleBackToNote}
    />
  );
}
