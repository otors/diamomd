import type { SyncTicketResponse } from "@diamomd/shared/notes";
import type { NoteLoadState } from "@/app/hooks/use-anonymous-note";
import type { VaultState } from "@/app/hooks/use-vault";

/**
 * What the editor needs from the page: where the vault and the open note come from, and how
 * nodes are created, renamed, deleted and synced. Actions reject with an `Error` whose message
 * is ready to show to the user.
 */
export type NodeSource = {
  vault: VaultState;
  isOwner?: boolean;
  /** Effective write permission for the active note; falls back to `vault.canEdit`. */
  canEditNote?: boolean;
  note: { load: NoteLoadState; retry: () => void };
  /** Returns the path (relative to the vault, without ".md") to open. */
  createNote: (parentPath: string | undefined, name: string, parentId?: string) => Promise<string>;
  /** Returns the new folder's path relative to the vault. */
  createFolder: (parentPath: string | undefined, name: string, parentId?: string) => Promise<string>;
  /** Renames on the server; `commit` then applies the new name to the local tree. */
  rename: (nodeId: string, name: string) => Promise<{ displayName: string; commit: () => void }>;
  remove: (nodeId: string) => Promise<void>;
  requestSyncTicket: (noteId: string, signal?: AbortSignal) => Promise<SyncTicketResponse>;
};
