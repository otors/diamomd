import { ServerShutdown } from "./close-events.js";
import { Connection, type SyncConnection, type SyncSocket } from "./connection.js";
import { SyncDocument } from "./document.js";

export interface SyncServerOptions {
  /** Close a connection that has sent nothing for this long. y-websocket clients renew awareness every ~15 s. */
  idleTimeoutMs?: number;
}

const closedConnection: SyncConnection = { handleMessage() {}, handleClose() {} };

export class SyncServer {
  readonly #documents = new Map<string, SyncDocument>();
  readonly #idleTimeoutMs: number;
  #destroyed = false;

  constructor({ idleTimeoutMs = 30_000 }: SyncServerOptions = {}) {
    this.#idleTimeoutMs = idleTimeoutMs;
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
    return new Connection(socket, document, this.#idleTimeoutMs, (connection) =>
      this.#removeConnection(document, connection),
    );
  }

  async destroy(): Promise<void> {
    this.#destroyed = true;
    for (const document of [...this.#documents.values()]) {
      for (const connection of document.connections()) connection.close(ServerShutdown);
    }
  }

  #getOrCreateDocument(name: string): SyncDocument {
    let document = this.#documents.get(name);
    if (!document) {
      document = new SyncDocument(name);
      this.#documents.set(name, document);
    }
    return document;
  }

  #removeConnection(document: SyncDocument, connection: Connection): void {
    document.removeConnection(connection);
    if (document.connectionCount > 0) return;
    document.destroy();
    this.#documents.delete(document.name);
  }
}
