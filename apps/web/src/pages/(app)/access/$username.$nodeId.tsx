import { normalizeUsername } from "@diamomd/shared/auth";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import { AccessSettingsPage } from "@/components/editor/access-settings-page";
import { authClient } from "@/lib/auth-client";

type AccessSearch = {
  path?: string;
  from?: string;
};

function parseAccessSearch(search: Record<string, unknown>): AccessSearch {
  return {
    path: typeof search.path === "string" ? search.path : undefined,
    from: typeof search.from === "string" ? search.from : undefined,
  };
}

export const Route = createFileRoute("/(app)/access/$username/$nodeId")({
  validateSearch: parseAccessSearch,
  component: NodeAccessRoute,
  head: () => ({ meta: [{ title: "Sharing & access | Diamo.md" }] }),
});

function isSafeInternalReturnPath(from: string | undefined): from is string {
  return Boolean(from && from.startsWith("/") && !from.startsWith("//"));
}

function NodeAccessRoute() {
  const { username, nodeId } = Route.useParams();
  const { path, from } = Route.useSearch();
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

  const breadcrumbParts = path ? path.split("/").filter(Boolean) : [];
  const nodeName = breadcrumbParts[breadcrumbParts.length - 1] ?? "Access settings";
  const governingPath = breadcrumbParts.length > 0 ? `/${breadcrumbParts.join("/")}` : null;

  const handleBackToNote = () => {
    if (isSafeInternalReturnPath(from)) {
      void navigate({ to: from });
      return;
    }
    void navigate({ to: "/u/$username", params: { username } });
  };

  return (
    <AccessSettingsPage
      key={nodeId}
      nodeId={nodeId}
      nodeName={nodeName}
      breadcrumbParts={breadcrumbParts}
      governingPath={governingPath}
      isOwner={isOwner}
      onBackToNote={handleBackToNote}
    />
  );
}
