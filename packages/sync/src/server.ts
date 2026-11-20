import { InternalError, ServerShutdown } from "./close-events.js";
import { Connection, type SyncConnection, type SyncSocket } from "./connection.js";
import { SyncDocument } from "./document.js";
import type { PersistenceErrorContext, SyncPersistence } from "./persistence.js";

export interface SyncServerOptions {
  /** Close a connection that has sent nothing for this long. y-websocket clients renew awareness every ~15 s. */
  idleTimeoutMs?: number;
  persistence?: SyncPersistence;
  onError?: (error: unknown, context: PersistenceErrorContext) => void;
}

const closedConnection: SyncConnection = { handleMessage() {}, handleClose() {} };

export class SyncServer {
  readonly #documents = new Map<string, SyncDocument>();
  readonly #idleTimeoutMs: number;
  readonly #persistence: SyncPersistence | undefined;
  readonly #onError: (error: unknown, context: PersistenceErrorContext) => void;
  #destroyed = false;

  constructor({
    idleTimeoutMs = 30_000,
    persistence,
    onError = (error, context) => console.error("Sync persistence failed", context, error),
  }: SyncServerOptions = {}) {
    this.#idleTimeoutMs = idleTimeoutMs;
    this.#persistence = persistence;
    this.#onError = onError;
  }

  hasDocument(name: string): boolean {
    return this.#documents.has(name);
  }

  /** The caller must have checked access to `documentName` already. */
  handleConnection(socket: SyncSocket, documentName: string): SyncConnection {
    // An upgrade whose access check was still running when shutdown began can arrive after destroy().
    if (this.#destroyed) {
      socket.close(ServerShutdown.code, ServerShutdown.reason);
      return closedConnection;
    }

    const document = this.#getOrCreateDocument(documentName);
    const connection = new Connection(socket, document, this.#idleTimeoutMs, (closed) =>
      this.#removeConnection(document, closed),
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

    document.loading = undefined;
    for (const connection of document.takeWaitingConnections()) connection.attach();
    if (document.connectionCount === 0) this.#unload(document);
  }

  #removeConnection(document: SyncDocument, connection: Connection): void {
    document.removeConnection(connection);
    if (document.loading || document.connectionCount > 0) return;
    this.#unload(document);
  }

  #unload(document: SyncDocument): void {
    document.destroy();
    if (this.#documents.get(document.name) === document) this.#documents.delete(document.name);
  }
}
