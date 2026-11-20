import type * as Y from "yjs";

export interface SyncPersistence {
  load(documentName: string, doc: Y.Doc): Promise<void>;
  /** Must read everything it needs from `doc` before its first await: the doc keeps changing. */
  store(documentName: string, doc: Y.Doc, lastChangedAt: Date): Promise<void>;
}

export interface PersistenceErrorContext {
  documentName: string;
  operation: "load" | "store";
}
