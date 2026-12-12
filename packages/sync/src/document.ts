import { Awareness, removeAwarenessStates } from "y-protocols/awareness";
import * as Y from "yjs";
import type { Connection } from "./connection.js";
import { awarenessMessage, updateMessage } from "./messages.js";
import type { DocumentSaver } from "./saver.js";

interface AwarenessChanges {
  added: number[];
  updated: number[];
  removed: number[];
}

export class SyncDocument {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  /** Each connection with the awareness client ids it has announced, so they can be removed when it leaves. */
  readonly #connections = new Map<Connection, Set<number>>();
  readonly #waiting = new Set<Connection>();
  loading: Promise<void> | undefined;
  saver: DocumentSaver | undefined;

  constructor(readonly name: string) {
    this.awareness.setLocalState(null);
    this.doc.on("update", this.#broadcastUpdate);
    this.awareness.on("update", this.#broadcastAwareness);
  }

  get connectionCount(): number {
    return this.#connections.size + this.#waiting.size;
  }

  connections(): Connection[] {
    return [...this.#connections.keys(), ...this.#waiting];
  }

  addWaitingConnection(connection: Connection): void {
    this.#waiting.add(connection);
  }

  takeWaitingConnections(): Connection[] {
    const waiting = [...this.#waiting];
    this.#waiting.clear();
    return waiting;
  }

  addConnection(connection: Connection): void {
    this.#connections.set(connection, new Set());
  }

  hasAwarenessClient(connection: Connection, clientId: number): boolean {
    return this.#connections.get(connection)?.has(clientId) ?? false;
  }

  isAwarenessClientOwnedByOther(clientId: number, connection: Connection): boolean {
    for (const [owner, clients] of this.#connections) {
      if (owner !== connection && clients.has(clientId)) return true;
    }
    return false;
  }

  removeConnection(connection: Connection): void {
    this.#waiting.delete(connection);
    const clients = this.#connections.get(connection);
    if (!clients) return;
    this.#connections.delete(connection);
    removeAwarenessStates(this.awareness, [...clients], null);
  }

  destroy(): void {
    this.saver?.dispose();
    this.awareness.destroy();
    this.doc.destroy();
  }

  #broadcastUpdate = (update: Uint8Array, origin: unknown) => {
    const message = updateMessage(update);
    for (const connection of this.#connections.keys()) {
      if (connection !== origin) connection.send(message);
    }
  };

  // Also sent back to the sender: y-websocket clients reconnect when they receive nothing for 30 s,
  // and their own awareness renewal (every ~15 s) is all a client alone on a note gets.
  #broadcastAwareness = ({ added, updated, removed }: AwarenessChanges, origin: unknown) => {
    const clients = this.#connections.get(origin as Connection);
    if (clients) {
      for (const id of added) clients.add(id);
      for (const id of removed) clients.delete(id);
    }

    const message = awarenessMessage(this.awareness, [...added, ...updated, ...removed]);
    for (const connection of this.#connections.keys()) connection.send(message);
  };
}
