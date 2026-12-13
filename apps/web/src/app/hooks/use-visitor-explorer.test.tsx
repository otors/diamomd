import { EXPLORER_MAX_DEPTH, type VaultNode } from "@diamomd/shared/vaults";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/notes-api";
import { listNodeChildren } from "@/lib/nodes-api";
import { createVisitorFolderLoader } from "./use-visitor-explorer";

function makeNode(id: string, name: string, parentId: string, isFolder = false): VaultNode {
  return {
    id,
    name: name.toLowerCase(),
    displayName: name,
    extension: "md",
    parentId,
    isFolder,
  };
}

describe("listNodeChildren", () => {
  it("validates and returns children from GET /api/nodes/:nodeId/children", async () => {
    const folderId = "11111111-1111-4111-8111-111111111111";
    const child = makeNode("22222222-2222-4222-8222-222222222222", "Child Note", folderId);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ nodes: [child] }), { status: 200 })),
    );

    const res = await listNodeChildren(folderId);
    expect(res).toEqual({ nodes: [child] });
    vi.unstubAllGlobals();
  });
});

describe("createVisitorFolderLoader", () => {
  it("loads folder children once, skips duplicate requests, and handles empty folders", async () => {
    const folderId = "11111111-1111-4111-8111-111111111111";
    const child = makeNode("22222222-2222-4222-8222-222222222222", "Note", folderId);
    const added: VaultNode[] = [];
    const fetchChildren = vi.fn(async () => [child]);
    let latestStates = {};

    const loader = createVisitorFolderLoader({
      fetchChildren,
      onNodes: (nodes) => added.push(...nodes),
      onStatesChange: (states) => {
        latestStates = states;
      },
    });

    await loader.load(folderId, { depth: 0 });
    expect(fetchChildren).toHaveBeenCalledTimes(1);
    expect(added).toEqual([child]);
    expect(loader.getState(folderId)).toEqual({ status: "ready" });

    // Second load without force does not repeat request
    await loader.load(folderId, { depth: 0 });
    expect(fetchChildren).toHaveBeenCalledTimes(1);

    // Empty folder
    const emptyId = "33333333-3333-4333-8333-333333333333";
    fetchChildren.mockResolvedValueOnce([]);
    await loader.load(emptyId, { depth: 1 });
    expect(loader.getState(emptyId)).toEqual({ status: "ready" });
    expect(latestStates).toHaveProperty(emptyId, { status: "ready" });
  });

  it("treats 404 as empty without an error state, and sets error state on 500 with retry via force", async () => {
    const hiddenId = "11111111-1111-4111-8111-111111111111";
    const failingId = "22222222-2222-4222-8222-222222222222";
    const child = makeNode("33333333-3333-4333-8333-333333333333", "Recovered", failingId);
    const added: VaultNode[] = [];
    const replaced: Array<{ folderId: string; nodes: readonly VaultNode[] }> = [];

    const fetchChildren = vi.fn(async (id: string): Promise<VaultNode[]> => {
      if (id === hiddenId) throw new ApiError("No owned node has this id.", 404, "NODE_NOT_FOUND");
      throw new ApiError("Server error", 500);
    });

    const loader = createVisitorFolderLoader({
      fetchChildren,
      onNodes: (nodes) => added.push(...nodes),
      onReplaceChildren: (folderId, nodes) => replaced.push({ folderId, nodes }),
      onStatesChange: () => {},
    });

    await loader.load(hiddenId);
    expect(loader.getState(hiddenId)).toEqual({ status: "ready" });
    expect(replaced).toEqual([{ folderId: hiddenId, nodes: [] }]);

    await loader.load(failingId);
    expect(loader.getState(failingId)).toEqual({ status: "error", message: "Couldn't load folder." });

    fetchChildren.mockResolvedValueOnce([child]);
    await loader.load(failingId, { force: true });
    expect(loader.getState(failingId)).toEqual({ status: "ready" });
    expect(replaced[1]).toEqual({ folderId: failingId, nodes: [child] });
  });

  it("ignores stale responses when superseded by force reload or reset", async () => {
    const folderId = "11111111-1111-4111-8111-111111111111";
    const staleChild = makeNode("22222222-2222-4222-8222-222222222222", "Stale", folderId);
    const freshChild = makeNode("33333333-3333-4333-8333-333333333333", "Fresh", folderId);
    const added: VaultNode[] = [];

    let resolveFirst!: (nodes: VaultNode[]) => void;
    let resolveSecond!: (nodes: VaultNode[]) => void;
    let call = 0;

    const fetchChildren = vi.fn(
      () =>
        new Promise<VaultNode[]>((resolve) => {
          call++;
          if (call === 1) resolveFirst = resolve;
          else resolveSecond = resolve;
        }),
    );

    const loader = createVisitorFolderLoader({
      fetchChildren,
      onNodes: (nodes) => added.push(...nodes),
      onStatesChange: () => {},
    });

    const first = loader.load(folderId);
    const second = loader.load(folderId, { force: true });

    resolveSecond([freshChild]);
    await second;
    resolveFirst([staleChild]);
    await first;

    expect(added).toEqual([freshChild]);

    // Reset clears cached states (e.g. after unlocking a secret)
    loader.reset();
    expect(loader.getState(folderId)).toEqual({ status: "idle" });
  });

  it("refuses to load folders at or beyond EXPLORER_MAX_DEPTH", async () => {
    const fetchChildren = vi.fn(async () => []);
    const loader = createVisitorFolderLoader({
      fetchChildren,
      onNodes: () => {},
      onStatesChange: () => {},
    });

    await loader.load("11111111-1111-4111-8111-111111111111", { depth: EXPLORER_MAX_DEPTH });
    expect(fetchChildren).not.toHaveBeenCalled();
  });
});
