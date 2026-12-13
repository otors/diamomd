import { EXPLORER_MAX_DEPTH } from "@diamomd/shared/vaults";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { VaultTreeNode } from "@/lib/build-tree";
import { ExplorerTree } from "./explorer-tree";

const noop = () => {};

const SAMPLE_TREE: VaultTreeNode[] = [
  {
    id: "folder-1",
    name: "my folder",
    displayName: "My Folder",
    path: "My Folder",
    isFolder: true,
    children: [
      {
        id: "note-1",
        name: "hello world",
        displayName: "Hello World",
        path: "My Folder/Hello World",
        isFolder: false,
        children: [],
      },
    ],
  },
  {
    id: "note-2",
    name: "welcome",
    displayName: "Welcome",
    path: "Welcome",
    isFolder: false,
    children: [],
  },
];

describe("ExplorerTree", () => {
  it("renders owner mode with Treasures at the top, expanded current Treasure, and active file highlight", () => {
    const html = renderToStaticMarkup(
      createElement(ExplorerTree, {
        mode: "owner",
        tree: SAMPLE_TREE,
        activeCanonicalPath: "my folder/hello world",
        openFolders: ["My Folder"],
        onToggleFolder: noop,
        onOpenFile: noop,
        ownerTreasures: {
          currentVaultId: "t-1",
          treasures: [
            {
              id: "t-1",
              name: "work",
              displayName: "Work",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
            {
              id: "t-2",
              name: "personal",
              displayName: "Personal",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
          onSelectTreasure: noop,
        },
      }),
    );

    expect(html).toContain("Work");
    expect(html).toContain("Personal");
    expect(html).toContain("My Folder");
    expect(html).toContain("Hello World.md");
    expect(html).toContain('aria-current="true"');
  });

  it("renders visitor mode states: loading, error with Retry, and empty folder", () => {
    const visitorTree: VaultTreeNode[] = [
      { id: "f-load", name: "loading", displayName: "LoadingDir", path: "LoadingDir", isFolder: true, children: [] },
      { id: "f-err", name: "err", displayName: "ErrorDir", path: "ErrorDir", isFolder: true, children: [] },
      { id: "f-empty", name: "empty", displayName: "EmptyDir", path: "EmptyDir", isFolder: true, children: [] },
    ];

    const html = renderToStaticMarkup(
      createElement(ExplorerTree, {
        mode: "visitor",
        tree: visitorTree,
        activeCanonicalPath: "",
        openFolders: ["LoadingDir", "ErrorDir", "EmptyDir"],
        onToggleFolder: noop,
        onOpenFile: noop,
        onRetryFolder: vi.fn(),
        getFolderState: (id) => {
          if (id === "f-load") return { status: "loading" };
          if (id === "f-err") return { status: "error", message: "Couldn't load folder." };
          return { status: "ready" };
        },
      }),
    );

    expect(html).toContain("Loading...");
    expect(html).toContain("Couldn&#x27;t load folder.");
    expect(html).toContain("Retry");
    expect(html).toContain("Empty");
  });

  it("stops expanding folders at EXPLORER_MAX_DEPTH", () => {
    let deepNode: VaultTreeNode = {
      id: "deep-limit",
      name: "limit",
      displayName: "LimitFolder",
      path: "LimitFolder",
      isFolder: true,
      children: [
        {
          id: "hidden-leaf",
          name: "leaf",
          displayName: "Leaf",
          path: "LimitFolder/Leaf",
          isFolder: false,
          children: [],
        },
      ],
    };
    for (let d = EXPLORER_MAX_DEPTH - 1; d >= 0; d--) {
      deepNode = {
        id: `d-${d}`,
        name: `f${d}`,
        displayName: `F${d}`,
        path: `F${d}`,
        isFolder: true,
        children: [deepNode],
      };
    }

    const html = renderToStaticMarkup(
      createElement(ExplorerTree, {
        mode: "visitor",
        tree: [deepNode],
        activeCanonicalPath: "",
        openFolders: Array.from({ length: EXPLORER_MAX_DEPTH + 1 }, (_, i) =>
          i === EXPLORER_MAX_DEPTH ? "LimitFolder" : `F${i}`,
        ),
        onToggleFolder: noop,
        onOpenFile: noop,
      }),
    );

    expect(html).toContain('data-depth-limit="true"');
    expect(html).toContain("LimitFolder");
    expect(html).not.toContain("Leaf.md");
  });

  it("renders standalone hasTree=false node and highlights it when active", () => {
    const html = renderToStaticMarkup(
      createElement(ExplorerTree, {
        mode: "visitor",
        tree: [
          {
            id: "standalone-note",
            name: "public leaf",
            displayName: "Public Leaf",
            path: "Private Dir/Public Leaf",
            isFolder: false,
            children: [],
          },
        ],
        activeCanonicalPath: "private dir/public leaf",
        openFolders: [],
        onToggleFolder: noop,
        onOpenFile: noop,
      }),
    );

    expect(html).toContain("Public Leaf.md");
    expect(html).toContain('aria-current="true"');
  });
});
