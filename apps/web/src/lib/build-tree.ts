import type { VaultNode } from "@diamomd/shared/vaults";

export type VaultTreeNode = {
  id: string;
  name: string;
  displayName: string;
  /** Path relative to the vault, without ".md". */
  path: string;
  children: VaultTreeNode[];
  isFolder: boolean;
};

function compareNodes(a: VaultTreeNode, b: VaultTreeNode): number {
  if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
  return a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" });
}

export type TreeInputNode = Pick<VaultNode, "id" | "name" | "displayName" | "parentId" | "isFolder">;

/**
 * Builds a sorted tree from the flat list returned by `GET /api/vaults/:vaultId/nodes` (or `access/tree`).
 * Nodes whose `parentId` does not connect back to `vaultId` are ignored.
 */
export function buildTree(nodes: readonly TreeInputNode[], vaultId: string, initialPath = ""): VaultTreeNode[] {
  const byParent = new Map<string, TreeInputNode[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    const list = byParent.get(node.parentId);
    if (list) list.push(node);
    else byParent.set(node.parentId, [node]);
  }

  const visited = new Set<string>();

  function buildLevel(parentId: string, parentPath: string): VaultTreeNode[] {
    const rawChildren = byParent.get(parentId);
    if (!rawChildren) return [];

    const items: VaultTreeNode[] = [];
    for (const node of rawChildren) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);

      const path = parentPath ? `${parentPath}/${node.displayName}` : node.displayName;
      const children = buildLevel(node.id, path);
      // Folder status comes from the backend `isFolder` flag, so empty folders appear as folders and notes with children stay files.
      const isFolder = node.isFolder;

      items.push({
        id: node.id,
        name: node.name,
        displayName: node.displayName,
        path,
        children,
        isFolder,
      });
    }

    items.sort(compareNodes);
    return items;
  }

  return buildLevel(vaultId, initialPath);
}

/** Collects all leaf (note) nodes in display order for sidebar search. */
export function collectTreeFiles(tree: readonly VaultTreeNode[]): VaultTreeNode[] {
  const files: VaultTreeNode[] = [];
  for (const node of tree) {
    if (node.isFolder) files.push(...collectTreeFiles(node.children));
    else files.push(node);
  }
  return files;
}
