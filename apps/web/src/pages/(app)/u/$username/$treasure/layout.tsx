import { createFileRoute, notFound } from "@tanstack/react-router";
import { openTreasure } from "@/app/hooks/use-owned-source";
import { fetchVault } from "@/app/hooks/use-vault";
import { ApiError } from "@/lib/notes-api";
import { TreasureEditor } from "./-components/treasure-editor";

export const Route = createFileRoute("/(app)/u/$username/$treasure")({
  loader: async ({ params, abortController }) => {
    try {
      return await fetchVault(openTreasure(params.username, params.treasure), abortController.signal);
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
