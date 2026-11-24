export type Folder = { name: string; files: string[] };
export type ContextTarget = {
  kind: "root" | "file" | "folder";
  name: string;
  folderName?: string;
  nodeId?: string;
  nodePath?: string;
};
export type Dialog = {
  kind: "create-file" | "create-folder" | "delete";
  target?: ContextTarget;
  folderName?: string;
  value: string;
};
