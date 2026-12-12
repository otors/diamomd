import { InternalError, ServerShutdown } from "./close-events.js";
import { Connection, type SyncConnection, type SyncSocket } from "./connection.js";
import { SyncDocument } from "./document.js";
import type { PersistenceErrorContext, SyncPersistence } from "./persistence.js";
import { DocumentSaver } from "./saver.js";

export interface SyncServerOptions {
  /** Close a connection that has sent nothing for this long. y-websocket clients renew awareness every ~15 s. */
  idleTimeoutMs?: number;
  persistence?: SyncPersistence;
  onError?: (error: unknown, context: PersistenceErrorContext) => void;
  saveDebounceMs?: number;
  /** Caps the debounce from the first unsaved edit, so constant typing is still saved. */
  saveMaxDebounceMs?: number;
  shutdownFlushTimeoutMs?: number;
}

export interface HandleConnectionOptions {
  readOnly?: boolean;
}

const closedConnection: SyncConnection = { handleMessage() {}, handleClose() {} };

export class SyncServer {
  readonly #documents = new Map<string, SyncDocument>();
  readonly #idleTimeoutMs: number;
  readonly #persistence: SyncPersistence | undefined;
  readonly #onError: (error: unknown, context: PersistenceErrorContext) => void;
  readonly #saveDebounceMs: number;
  readonly #saveMaxDebounceMs: number;
  readonly #shutdownFlushTimeoutMs: number;
  #destroyed = false;

  constructor({
    idleTimeoutMs = 30_000,
    persistence,
    onError = (error, context) => console.error("Sync persistence failed", context, error),
    saveDebounceMs = 2000,
    saveMaxDebounceMs = 10_000,
    shutdownFlushTimeoutMs = 10_000,
  }: SyncServerOptions = {}) {
    this.#idleTimeoutMs = idleTimeoutMs;
    this.#persistence = persistence;
    this.#onError = onError;
    this.#saveDebounceMs = saveDebounceMs;
    this.#saveMaxDebounceMs = saveMaxDebounceMs;
    this.#shutdownFlushTimeoutMs = shutdownFlushTimeoutMs;
  }

  hasDocument(name: string): boolean {
    return this.#documents.has(name);
  }

  /** The caller must have checked access to `documentName` already. */
  handleConnection(socket: SyncSocket, documentName: string, options?: HandleConnectionOptions): SyncConnection {
    // An upgrade whose access check was still running when shutdown began can arrive after destroy().
    if (this.#destroyed) {
      socket.close(ServerShutdown.code, ServerShutdown.reason);
      return closedConnection;
    }

    const document = this.#getOrCreateDocument(documentName);
    const connection = new Connection(
      socket,
      document,
      this.#idleTimeoutMs,
      (closed) => this.#removeConnection(document, closed),
      options?.readOnly ?? false,
    );
    if (document.loading) document.addWaitingConnection(connection);
    else connection.attach();
    return connection;
  }

  async destroy(): Promise<void> {
    this.#destroyed = true;
    const documents = [...this.#documents.values()];
    for (const document of documents) {
      for (const connection of document.connections()) connection.close(ServerShutdown);
    }
    await Promise.all(documents.map((document) => document.loading));
    await Promise.all([...this.#documents.values()].map((document) => this.#flush(document)));
  }

  #getOrCreateDocument(name: string): SyncDocument {
    let document = this.#documents.get(name);
    if (!document) {
      document = new SyncDocument(name);
      this.#documents.set(name, document);
      if (this.#persistence) document.loading = this.#load(document, this.#persistence);
    }
    return document;
  }

  async #load(document: SyncDocument, persistence: SyncPersistence): Promise<void> {
    try {
      await persistence.load(document.name, document.doc);
    } catch (error) {
      this.#documents.delete(document.name);
      for (const connection of document.takeWaitingConnections()) connection.close(InternalError);
      document.destroy();
      this.#onError(error, { documentName: document.name, operation: "load" });
      return;
    }

    const saver = new DocumentSaver(document.name, document.doc, persistence, {
      debounceMs: this.#saveDebounceMs,
      maxDebounceMs: this.#saveMaxDebounceMs,
      onError: this.#onError,
      onClean: () => {
        if (document.connectionCount === 0) this.#unload(document);
      },
    });
    document.saver = saver;
    document.doc.on("update", () => saver.markChanged());
    document.loading = undefined;
    for (const connection of document.takeWaitingConnections()) connection.attach();
    if (document.connectionCount === 0) this.#unloadWhenSaved(document);
  }

  #removeConnection(document: SyncDocument, connection: Connection): void {
    document.removeConnection(connection);
    if (document.loading || document.connectionCount > 0) return;
    this.#unloadWhenSaved(document);
  }

  #unloadWhenSaved(document: SyncDocument): void {
    if (!document.saver || document.saver.isClean) this.#unload(document);
    else void document.saver.saveNow();
  }

  async #flush(document: SyncDocument): Promise<void> {
    if (!document.saver) return;
    if (!(await document.saver.flush(this.#shutdownFlushTimeoutMs))) {
      this.#onError(new Error("Unsaved changes were lost at shutdown"), {
        documentName: document.name,
        operation: "store",
      });
    }
    this.#unload(document);
  }

  #unload(document: SyncDocument): void {
    if (this.#documents.get(document.name) !== document) return;
    this.#documents.delete(document.name);
    document.destroy();
  }
}
