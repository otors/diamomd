export type ContextTarget = {
  kind: "root" | "file" | "folder";
  name: string;
  folderName?: string;
  nodeId?: string;
  parentNodeId?: string;
  nodePath?: string;
};
export type Dialog = {
  kind: "create-file" | "create-folder" | "delete";
  target?: ContextTarget;
  folderName?: string;
  value: string;
};

export function getEntryContextMenuFlags(actions: { canEdit: boolean; isOwner: boolean }, kind: ContextTarget["kind"]) {
  return {
    showOpenInTab: kind === "file",
    showCreate: actions.canEdit,
    showAccessSettings: actions.isOwner,
    showModify: actions.canEdit && kind !== "root",
  };
}
