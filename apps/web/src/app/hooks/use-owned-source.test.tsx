import type { VaultNode } from "@diamomd/shared/vaults";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTree } from "@/lib/build-tree";
import { openTreasure } from "./use-owned-source";
import { findNodeByPath } from "./use-resolve-note";
import { formatCountdown } from "./use-secret-unlock";
import { fetchVault } from "./use-vault";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("P7 front-end Not Found parity for hidden vs missing paths", () => {
  it("openTreasure returns identical 404 ApiError for a private treasure without secret and a non-existent treasure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.endsWith("/resolve")) {
          return new Response(JSON.stringify({ error: "NODE_NOT_FOUND", message: "No owned node has this path." }), {
            status: 404,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            user: { username: "alice", displayUsername: "Alice" },
            treasures: [
              {
                id: "11111111-1111-4111-8111-111111111111",
                name: "publictreasure",
                displayName: "PublicTreasure",
                createdAt: "2026-01-01T00:00:00.000Z",
                updatedAt: "2026-01-01T00:00:00.000Z",
              },
            ],
            canCreateTreasure: false,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const signal = new AbortController().signal;
    const hiddenErr = await openTreasure("alice", "PrivateTreasure")(signal).catch((e: unknown) => e);
    const missingErr = await openTreasure("alice", "DoesNotExist")(signal).catch((e: unknown) => e);

    expect(hiddenErr).toEqual(missingErr);
    expect(hiddenErr).toMatchObject({ status: 404, code: "VAULT_NOT_FOUND" });
  });

  it("openTreasure returns locked for a private treasure with secret and ready once unlocked", async () => {
    let unlocked = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.endsWith("/resolve")) {
          return new Response(
            JSON.stringify(
              unlocked
                ? {
                    status: "ok",
                    node: {
                      id: "33333333-3333-4333-8333-333333333333",
                      name: "secrettreasure",
                      displayName: "SecretTreasure",
                      extension: "md",
                      parentId: null,
                      isFolder: true,
                    },
                    access: { level: "read", isOwner: false, canRaiseWithSecret: false },
                  }
                : { status: "locked" },
            ),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            user: { username: "alice", displayUsername: "Alice" },
            treasures: [],
            canCreateTreasure: false,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const signal = new AbortController().signal;
    expect(await openTreasure("alice", "SecretTreasure")(signal)).toEqual({ status: "locked" });

    unlocked = true;
    expect(await openTreasure("alice", "SecretTreasure")(signal)).toEqual({
      vault: { id: "33333333-3333-4333-8333-333333333333", displayName: "SecretTreasure" },
      canEdit: false,
      isOwner: false,
    });
  });

  it("formatCountdown formats seconds and minutes cleanly", () => {
    expect(formatCountdown(45)).toBe("45s");
    expect(formatCountdown(60)).toBe("1m");
    expect(formatCountdown(125)).toBe("2m 5s");
  });

  it("findNodeByPath returns null for both hidden and non-existent paths under private folders (with and without secret)", () => {
    const vaultId = "11111111-1111-4111-8111-111111111111";
    // GET /vaults/:vaultId/nodes filters out PrivateFolder, SecretFolder, and all their descendants.
    const visibleNodesFromApi: VaultNode[] = [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "publicnote",
        displayName: "PublicNote",
        extension: "md",
        parentId: vaultId,
        isFolder: false,
      },
    ];

    expect(findNodeByPath(visibleNodesFromApi, vaultId, "PrivateFolder/HiddenNote")).toBeNull();
    expect(findNodeByPath(visibleNodesFromApi, vaultId, "PrivateFolder/DoesNotExist")).toBeNull();
    expect(findNodeByPath(visibleNodesFromApi, vaultId, "SecretFolder/HiddenNote")).toBeNull();
    expect(findNodeByPath(visibleNodesFromApi, vaultId, "SecretFolder/DoesNotExist")).toBeNull();
  });

  it("openTreasure with subPath opens a public note inside a private treasure without listing vault nodes", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes("/resolve?path=PrivateDir%2FPublicLeaf")) {
          return new Response(
            JSON.stringify({
              status: "ok",
              node: {
                id: "44444444-4444-4444-8444-444444444444",
                name: "publicleaf",
                displayName: "PublicLeaf",
                extension: "md",
                parentId: "55555555-5555-4555-8555-555555555555",
                isFolder: false,
              },
              access: { level: "read", isOwner: false, canRaiseWithSecret: false },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url.includes("/resolve")) {
          return new Response(JSON.stringify({ error: "NODE_NOT_FOUND", message: "No owned node has this path." }), {
            status: 404,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            user: { username: "alice", displayUsername: "Alice" },
            treasures: [],
            canCreateTreasure: false,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const signal = new AbortController().signal;
    const loaded = await fetchVault(openTreasure("alice", "PrivateTreasure", "PrivateDir/PublicLeaf"), signal);

    expect(loaded).toEqual({
      status: "ready",
      vault: { id: "44444444-4444-4444-8444-444444444444", displayName: "PrivateTreasure" },
      canEdit: false,
      isOwner: false,
      hasTree: false,
      standaloneNode: {
        id: "44444444-4444-4444-8444-444444444444",
        name: "publicleaf",
        displayName: "PublicLeaf",
        extension: "md",
        parentId: "55555555-5555-4555-8555-555555555555",
        isFolder: false,
      },
      nodes: [],
    });
    expect(requestedUrls).toEqual([
      "/api/users/alice",
      "/api/users/alice/treasures/PrivateTreasure/resolve?path=PrivateDir%2FPublicLeaf",
    ]);

    const missingErr = await openTreasure(
      "alice",
      "PrivateTreasure",
      "PrivateDir/DoesNotExist",
    )(signal).catch((e: unknown) => e);
    expect(missingErr).toMatchObject({ status: 404, code: "VAULT_NOT_FOUND" });
  });

  it("openTreasure with subPath returns locked for a secret-protected path inside a private treasure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("/resolve?path=SecretFolder%2FNote")) {
          return new Response(JSON.stringify({ status: "locked" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            user: { username: "alice", displayUsername: "Alice" },
            treasures: [],
            canCreateTreasure: false,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const signal = new AbortController().signal;
    expect(await openTreasure("alice", "SecretTreasure", "SecretFolder/Note")(signal)).toEqual({ status: "locked" });
  });

  it("buildTree constructs child paths with parent path + displayName preserving spaces and special characters", () => {
    const rootId = "11111111-1111-4111-8111-111111111111";
    const folderId = "22222222-2222-4222-8222-222222222222";
    const noteId = "33333333-3333-4333-8333-333333333333";

    const tree = buildTree(
      [
        { id: folderId, name: "my folder & notes", displayName: "My Folder & Notes", parentId: rootId, isFolder: true },
        { id: noteId, name: "café 100%", displayName: "Café 100%", parentId: folderId, isFolder: false },
      ],
      rootId,
    );

    expect(tree).toHaveLength(1);
    expect(tree[0]!.path).toBe("My Folder & Notes");
    expect(tree[0]!.children[0]!.path).toBe("My Folder & Notes/Café 100%");

    const standaloneChildren = buildTree(
      [{ id: noteId, name: "café 100%", displayName: "Café 100%", parentId: folderId, isFolder: false }],
      folderId,
      "Private Dir/Public Folder",
    );
    expect(standaloneChildren[0]!.path).toBe("Private Dir/Public Folder/Café 100%");
  });
});
