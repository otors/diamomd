import { canonicalize } from "@diamomd/shared/names";
import type { VaultNode } from "@diamomd/shared/vaults";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/notes-api";
import { listVaultNodes, openVaultNote } from "@/lib/vaults-api";
import type { VaultState } from "./use-vault";

export type ResolvedNoteState = {
  status: "idle" | "loading" | "ready" | "error" | "not_found";
  noteId: string | null;
  error: string | null;
  isFolderError?: boolean;
  retry: () => void;
};

type ResolveResult =
  | { key: string; status: "ready"; noteId: string }
  | { key: string; status: "error"; message: string; isFolderError?: boolean }
  | { key: string; status: "not_found" };

/**
 * Walks the flat node list from `vaultId` down through `subPath` segments,
 * matching each segment by its canonical `name`. Returns `null` if any segment is missing.
 */
export function findNodeByPath(nodes: readonly VaultNode[], vaultId: string, subPath: string): VaultNode | null {
  if (!subPath) return null;
  const segments = subPath.split("/");
  if (segments.some((segment) => segment === "")) return null;

  let parentId = vaultId;
  let current: VaultNode | null = null;
  for (const segment of segments) {
    const targetName = canonicalize(segment);
    const match = nodes.find((node) => node.parentId === parentId && node.name === targetName);
    if (!match) return null;
    current = match;
    parentId = match.id;
  }
  return current;
}

export function findNodeIdByPath(nodes: readonly VaultNode[], vaultId: string, subPath: string): string | null {
  const node = findNodeByPath(nodes, vaultId, subPath);
  return node && !node.isFolder ? node.id : null;
}

function describeResolveError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "NAME_CONFLICT" || error.status === 409) return "This path is a folder";
    if (error.code === "INVALID_PATH") return error.message;
  }
  return "Couldn't open this note.";
}

export function useResolveNote({ vault, subPath }: { vault: VaultState; subPath: string }): ResolvedNoteState {
  const [attempt, setAttempt] = useState(0);
  const [resolved, setResolved] = useState<ResolveResult | null>(null);

  const vaultId = vault.vault?.id ?? "";
  const existingNode = vault.status === "ready" && vaultId ? findNodeByPath(vault.nodes, vaultId, subPath) : null;
  const existingId = existingNode && !existingNode.isFolder ? existingNode.id : null;
  const isKnownFolder = existingNode?.isFolder ?? false;
  const requestKey = `${vaultId}:${subPath}#${attempt}`;
  const addNodes = vault.addNodes;

  useEffect(() => {
    if (vault.status !== "ready" || !vaultId || !subPath || existingNode) return;

    const controller = new AbortController();
    const key = requestKey;

    openVaultNote(vaultId, subPath, controller.signal)
      .then(async (note) => {
        if (controller.signal.aborted) return;

        if (note.displayPath.length === 1) {
          const displayName = note.displayPath[0]!;
          addNodes([
            {
              id: note.id,
              name: canonicalize(displayName),
              displayName,
              extension: "md",
              parentId: vaultId,
              isFolder: false,
            },
          ]);
        } else {
          // Multi-segment opens may have created intermediate folders whose ids aren't in OpenNoteResponse.
          const { nodes } = await listVaultNodes(vaultId, controller.signal);
          if (controller.signal.aborted) return;
          addNodes(nodes);
        }

        setResolved({ key, status: "ready", noteId: note.id });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) {
          setResolved({ key, status: "not_found" });
          return;
        }
        const isFolderError = error instanceof ApiError && (error.code === "NAME_CONFLICT" || error.status === 409);
        setResolved({ key, status: "error", message: describeResolveError(error), isFolderError });
      });

    return () => controller.abort();
  }, [vault.status, vaultId, subPath, existingNode, requestKey, addNodes]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  if (!subPath) {
    return { status: "idle", noteId: null, error: null, retry };
  }

  if (vault.status === "error") {
    return { status: "error", noteId: null, error: vault.error, retry: vault.retry };
  }

  if (vault.status === "loading") {
    return { status: "loading", noteId: null, error: null, retry };
  }

  if (isKnownFolder) {
    return { status: "error", noteId: null, error: "This path is a folder", isFolderError: true, retry };
  }

  if (existingId) {
    return { status: "ready", noteId: existingId, error: null, retry };
  }

  if (resolved?.key === requestKey) {
    if (resolved.status === "ready") return { status: "ready", noteId: resolved.noteId, error: null, retry };
    if (resolved.status === "not_found") return { status: "not_found", noteId: null, error: null, retry };
    return { status: "error", noteId: null, error: resolved.message, isFolderError: resolved.isFolderError, retry };
  }

  return { status: "loading", noteId: null, error: null, retry };
}
