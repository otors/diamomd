import type { VaultNode } from "@diamomd/shared/vaults";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openTreasure } from "./use-owned-source";
import { findNodeByPath } from "./use-resolve-note";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("P7 front-end Not Found parity for hidden vs missing paths", () => {
  it("openTreasure returns identical 404 ApiError for a private treasure and a non-existent treasure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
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
          ),
      ),
    );

    const signal = new AbortController().signal;
    const hiddenErr = await openTreasure("alice", "PrivateTreasure")(signal).catch((e: unknown) => e);
    const missingErr = await openTreasure("alice", "DoesNotExist")(signal).catch((e: unknown) => e);

    expect(hiddenErr).toEqual(missingErr);
    expect(hiddenErr).toMatchObject({ status: 404, code: "VAULT_NOT_FOUND" });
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
});
