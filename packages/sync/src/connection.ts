import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { applyAwarenessUpdate } from "y-protocols/awareness";
import {
  messageYjsSyncStep1,
  messageYjsSyncStep2,
  messageYjsUpdate,
  readSyncMessage,
  readSyncStep1,
} from "y-protocols/sync";
import { ConnectionTimeout, ResetConnection, type CloseEvent } from "./close-events.js";
import type { SyncDocument } from "./document.js";
import { awarenessMessage, MessageType, syncStep1Message } from "./messages.js";

/** What a framework adapter provides for one WebSocket. */
export interface SyncSocket {
  send(data: Uint8Array): void;
  close(code?: number, reason?: string): void;
}

/** What a framework adapter forwards its socket events to. */
export interface SyncConnection {
  handleMessage(data: Uint8Array): void;
  handleClose(): void;
}

const MAX_QUEUED_MESSAGES = 1000;
const MAX_QUEUED_BYTES = 5 * 1024 * 1024;

function filterAwarenessUpdate(
  update: Uint8Array,
  isAllowed: (clientId: number, isRemoval: boolean) => boolean,
): Uint8Array | null {
  const decoder = decoding.createDecoder(update);
  const len = decoding.readVarUint(decoder);
  const kept: { clientId: number; clock: number; rawState: string }[] = [];

  for (let i = 0; i < len; i++) {
    const clientId = decoding.readVarUint(decoder);
    const clock = decoding.readVarUint(decoder);
    const rawState = decoding.readVarString(decoder);
    const parsed: unknown = JSON.parse(rawState);
    if (isAllowed(clientId, parsed === null)) {
      kept.push({ clientId, clock, rawState });
    }
  }

  if (kept.length === 0) return null;
  if (kept.length === len) return update;

  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, kept.length);
  for (const entry of kept) {
    encoding.writeVarUint(encoder, entry.clientId);
    encoding.writeVarUint(encoder, entry.clock);
    encoding.writeVarString(encoder, entry.rawState);
  }
  return encoding.toUint8Array(encoder);
}

export class Connection implements SyncConnection {
  readonly #socket: SyncSocket;
  readonly #document: SyncDocument;
  readonly #idleTimeoutMs: number;
  readonly #onClosed: (connection: Connection) => void;
  readonly #readOnly: boolean;
  #closed = false;
  #idleTimer: ReturnType<typeof setTimeout> | undefined;
  #queue: Uint8Array[] | undefined = [];
  #queuedBytes = 0;

  constructor(
    socket: SyncSocket,
    document: SyncDocument,
    idleTimeoutMs: number,
    onClosed: (connection: Connection) => void,
    readOnly = false,
  ) {
    this.#socket = socket;
    this.#document = document;
    this.#idleTimeoutMs = idleTimeoutMs;
    this.#onClosed = onClosed;
    this.#readOnly = readOnly;
    this.#resetIdleTimer();
  }

  attach(): void {
    if (this.#closed || !this.#queue) return;
    const queued = this.#queue;
    this.#queue = undefined;
    this.#document.addConnection(this);
    this.send(syncStep1Message(this.#document.doc));
    const clients = [...this.#document.awareness.getStates().keys()];
    if (clients.length > 0) this.send(awarenessMessage(this.#document.awareness, clients));
    for (const data of queued) this.#handleMessage(data);
  }

  send(data: Uint8Array): void {
    if (!this.#closed) this.#socket.send(data);
  }

  handleMessage(data: Uint8Array): void {
    if (this.#closed) return;
    this.#resetIdleTimer();
    if (!this.#queue) {
      this.#handleMessage(data);
      return;
    }
    this.#queue.push(data);
    this.#queuedBytes += data.byteLength;
    if (this.#queue.length > MAX_QUEUED_MESSAGES || this.#queuedBytes > MAX_QUEUED_BYTES) {
      this.close(ResetConnection);
    }
  }

  handleClose(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#queue = undefined;
    clearTimeout(this.#idleTimer);
    this.#onClosed(this);
  }

  close(event: CloseEvent): void {
    if (this.#closed) return;
    this.#socket.close(event.code, event.reason);
    this.handleClose();
  }

  #handleMessage(data: Uint8Array): void {
    if (this.#closed) return;
    try {
      this.#readMessage(data);
    } catch {
      this.close(ResetConnection);
    }
  }

  #readMessage(data: Uint8Array): void {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);

    switch (type) {
      case MessageType.Sync: {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MessageType.Sync);
        if (this.#readOnly) {
          const syncType = decoding.readVarUint(decoder);
          switch (syncType) {
            case messageYjsSyncStep1:
              readSyncStep1(decoder, encoder, this.#document.doc);
              break;
            case messageYjsSyncStep2:
            case messageYjsUpdate:
              // Discard document mutations silently: legitimate read-only clients reply with SyncStep2 to our SyncStep1.
              break;
            default:
              throw new Error("Unknown message type");
          }
        } else {
          // Without the handler, y-protocols logs a bad update to the console and keeps the sender connected.
          readSyncMessage(decoder, encoder, this.#document.doc, this, (error) => {
            throw error;
          });
        }
        if (encoding.length(encoder) > 1) this.send(encoding.toUint8Array(encoder));
        break;
      }
      case MessageType.Awareness: {
        const update = decoding.readVarUint8Array(decoder);
        if (!this.#readOnly) {
          applyAwarenessUpdate(this.#document.awareness, update, this);
          break;
        }
        const filtered = filterAwarenessUpdate(update, (clientId, isRemoval) => {
          if (this.#document.hasAwarenessClient(this, clientId)) return true;
          if (isRemoval) return false;
          return !this.#document.isAwarenessClientOwnedByOther(clientId, this);
        });
        if (filtered) applyAwarenessUpdate(this.#document.awareness, filtered, this);
        break;
      }
      case MessageType.QueryAwareness:
        this.send(awarenessMessage(this.#document.awareness, [...this.#document.awareness.getStates().keys()]));
        break;
      // Auth is reserved for raising permission mid-session (Permission cards); unknown types are
      // ignored so newer clients keep working.
    }
  }

  #resetIdleTimer(): void {
    clearTimeout(this.#idleTimer);
    this.#idleTimer = setTimeout(() => this.close(ConnectionTimeout), this.#idleTimeoutMs);
  }
}
