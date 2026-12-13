import { createFileRoute, notFound } from "@tanstack/react-router";
import { openTreasure } from "@/app/hooks/use-owned-source";
import { fetchVault } from "@/app/hooks/use-vault";
import { ApiError } from "@/lib/notes-api";
import { TreasureEditor } from "./-components/treasure-editor";

function extractTreasureSubPath(pathname: string): string | undefined {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length <= 3) return undefined;
  return segments
    .slice(3)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/");
}

export const Route = createFileRoute("/(app)/u/$username/$treasure")({
  loader: async ({ params, location, abortController }) => {
    try {
      const subPath = extractTreasureSubPath(location.pathname);
      return await fetchVault(openTreasure(params.username, params.treasure, subPath), abortController.signal);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) throw notFound();
      throw error;
    }
  },
  // The editor edits its own copy of the tree: reload when the Treasure is entered (fresh tree and edit rights),
  // never while moving between its notes, which would throw those edits away.
  shouldReload: ({ cause }) => cause === "enter",
  // Rendered here rather than in the child routes so moving between the Treasure root and its notes
  // doesn't remount the editor and lose the nodes created since the load.
  component: TreasureEditor,
});
