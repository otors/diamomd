import type { NodeAccessTreeResponse } from "@diamomd/shared/vaults";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccessTreePanel, deriveTreeContext, shouldFetchAccessTree } from "./access-tree-panel";

const noop = () => {};

const ROOT_ID = "00000000-0000-4000-8000-000000000001";
const FOLDER_ID = "00000000-0000-4000-8000-000000000002";
const NOTE_ID = "00000000-0000-4000-8000-000000000003";

const sampleTree: NodeAccessTreeResponse = {
  rootNodeId: ROOT_ID,
  nodes: [
    {
      id: ROOT_ID,
      name: "field-notes",
      displayName: "Field notes",
      parentId: null,
      isFolder: true,
      effectiveMode: "public_read",
      source: "default",
    },
    {
      id: FOLDER_ID,
      name: "research",
      displayName: "Research",
      parentId: ROOT_ID,
      isFolder: true,
      effectiveMode: "private",
      source: "own",
    },
    {
      id: NOTE_ID,
      name: "interview-notes",
      displayName: "Interview notes",
      parentId: FOLDER_ID,
      isFolder: false,
      effectiveMode: "private",
      source: "inherited",
    },
  ],
};

describe("AccessTreePanel", () => {
  it("renders loading, error, and refresh_error without stale tree items", () => {
    const loadingHtml = renderToStaticMarkup(
      createElement(AccessTreePanel, {
        treeState: { status: "loading" },
        selectedNodeId: NOTE_ID,
        openFolders: [],
        onToggleFolder: noop,
        onSelectNode: noop,
        onRetry: noop,
      }),
    );
    expect(loadingHtml).toContain("Loading tree");
    expect(loadingHtml).not.toContain("Field notes");

    const errorHtml = renderToStaticMarkup(
      createElement(AccessTreePanel, {
        treeState: { status: "error", message: "Failed to load" },
        selectedNodeId: NOTE_ID,
        openFolders: [],
        onToggleFolder: noop,
        onSelectNode: noop,
        onRetry: noop,
      }),
    );
    expect(errorHtml).toContain("Couldn&#x27;t load tree");
    expect(errorHtml).toContain("Retry loading");

    const refreshErrorHtml = renderToStaticMarkup(
      createElement(AccessTreePanel, {
        treeState: { status: "refresh_error", message: "Reload failed" },
        selectedNodeId: NOTE_ID,
        openFolders: [],
        onToggleFolder: noop,
        onSelectNode: noop,
        onRetry: noop,
      }),
    );
    expect(refreshErrorHtml).toContain("Couldn&#x27;t reload tree");
    expect(refreshErrorHtml).toContain("Retry loading");
    expect(refreshErrorHtml).not.toContain("Field notes");
    expect(refreshErrorHtml).not.toContain("Research");
  });

  it("renders root, folders, notes, mode/source badges, keyboard triggers, and selected node", () => {
    const html = renderToStaticMarkup(
      createElement(AccessTreePanel, {
        treeState: { status: "ready", data: sampleTree },
        selectedNodeId: NOTE_ID,
        openFolders: [FOLDER_ID],
        onToggleFolder: noop,
        onSelectNode: noop,
        onRetry: noop,
      }),
    );
    expect(html).toContain("Field notes");
    expect(html).toContain("Research");
    expect(html).toContain("Interview notes");
    expect(html).toContain("Public read-only");
    expect(html).toContain("Default");
    expect(html).toContain("Private");
    expect(html).toContain("Own");
    expect(html).toContain("Inherited");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('aria-label="Collapse Research"');
  });
});

describe("deriveTreeContext and guards", () => {
  it("derives breadcrumb, nodeName, governingPath, and ancestorFolderIds from tree", () => {
    expect(deriveTreeContext(sampleTree, NOTE_ID)).toEqual({
      breadcrumbParts: ["Field notes", "Research", "Interview notes"],
      nodeName: "Interview notes",
      governingPath: "/Field notes/Research/Interview notes",
      ancestorFolderIds: [ROOT_ID, FOLDER_ID],
    });
  });

  it("returns empty defaults when tree is null or nodeId belongs to another Treasure", () => {
    expect(deriveTreeContext(null, NOTE_ID)).toEqual({
      breadcrumbParts: [],
      nodeName: "Access settings",
      governingPath: null,
      ancestorFolderIds: [],
    });
    expect(deriveTreeContext(sampleTree, "99999999-9999-4999-8999-999999999999")).toEqual({
      breadcrumbParts: [],
      nodeName: "Access settings",
      governingPath: null,
      ancestorFolderIds: [],
    });
  });

  it("only fetches tree for owner", () => {
    expect(shouldFetchAccessTree({ nodeId: NOTE_ID, isOwner: false })).toBe(false);
    expect(shouldFetchAccessTree({ nodeId: null, isOwner: true })).toBe(false);
    expect(shouldFetchAccessTree({ nodeId: NOTE_ID, isOwner: true })).toBe(true);
  });
});
