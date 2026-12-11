import { API_PREFIX } from "@diamomd/shared";
import { syncQuerySchema } from "@diamomd/shared/notes";
import { z } from "zod";

const Y_PROTOCOLS_SPEC = "https://github.com/yjs/y-protocols/blob/master/PROTOCOL.md";

const description = `
Live editing of a note: one [Yjs](https://yjs.dev) document per note, kept in sync between everyone connected to it.

This document describes the **server**: \`receive\` operations are frames the client sends, \`send\` operations are frames
the server sends.

## Connecting
1. Get a ticket: \`POST ${API_PREFIX}/notes/{id}/sync-ticket\` (see the REST API). Tickets are single-use and expire after 30 s.
2. Connect a [\`y-websocket\`](https://github.com/yjs/y-websocket) \`WebsocketProvider\` to \`<server>${API_PREFIX}/sync\`, with the
   note id as room name and \`params: { ticket }\`. The note text is the Yjs text \`content\`
   (\`doc.getText("content")\`).
3. Fetch a new ticket before every reconnect and put it in \`provider.params.ticket\`.

## Refused connections
Invalid path parameters fail before the upgrade with HTTP 400. Ticket and access checks happen right after the
upgrade and close the socket without loading the note:

| Code | Reason | Cause |
|---|---|---|
| 4401 | \`unauthorized\` | The ticket is missing, already used, expired or for another note. Same answer for every id. |
| 4403 | \`forbidden\` | The ticket is valid, but the viewer does not have write access to the note. |
| 4404 | \`note_not_found\` | The ticket is valid, but the note no longer exists. |

## Close codes
| Code | Meaning |
|---|---|
| 1001 | The server is shutting down. Reconnect with a new ticket. |
| 1009 | A frame was larger than 1 MiB. |
| 1011 | The note could not be loaded. Reconnect with a new ticket. |
| 4205 | A frame could not be decoded. |
| 4208 | Nothing was received for 30 s. \`y-websocket\` sends awareness every ~15 s, so this means the client stalled. |

\`y-websocket\` treats codes 4400–4499 as permanent and stops reconnecting; every other close code is transient (fetch a
new ticket before reconnecting).
`.trim();

function binaryMessage(name: string, title: string, summary: string, prefix: string) {
  return {
    name,
    title,
    summary,
    description: `${summary}\n\nBinary frame starting with the varuint prefix \`${prefix}\`. See the [y-protocols spec](${Y_PROTOCOLS_SPEC}).`,
    contentType: "application/octet-stream",
    payload: { type: "string", format: "binary" },
  };
}

const messages = {
  syncStep1: binaryMessage(
    "syncStep1",
    "Sync step 1",
    "The sender's state vector: what it already has. Answered with sync step 2.",
    "0, 0",
  ),
  syncStep2: binaryMessage(
    "syncStep2",
    "Sync step 2",
    "The changes the other side is missing, in answer to sync step 1.",
    "0, 1",
  ),
  update: binaryMessage("update", "Update", "An incremental Yjs update: one or more edits to the note.", "0, 2"),
  awareness: binaryMessage(
    "awareness",
    "Awareness",
    "Presence states (y-protocols awareness). The server relays them to every client, the sender included.",
    "1",
  ),
  queryAwareness: binaryMessage(
    "queryAwareness",
    "Query awareness",
    "Asks the server for every current presence state; it answers with an awareness frame.",
    "3",
  ),
};

const channelMessage = (name: keyof typeof messages) => ({ $ref: `#/channels/noteSync/messages/${name}` });
const syncMessages = [channelMessage("syncStep1"), channelMessage("syncStep2"), channelMessage("update")];

function ticketQuerySchema() {
  const { $schema: _, ...schema } = z.toJSONSchema(syncQuerySchema);
  return schema;
}

export function buildSyncAsyncApi({ host, secure }: { host: string; secure: boolean }) {
  return {
    asyncapi: "3.1.0",
    info: { title: "Diamo.md note sync", version: "1.0.0", description },
    defaultContentType: "application/octet-stream",
    servers: {
      api: { host, protocol: secure ? "wss" : "ws", description: "The API server." },
    },
    channels: {
      noteSync: {
        address: `${API_PREFIX}/sync/{id}`,
        title: "Note sync",
        description: "One WebSocket per note and client. Speaks the y-websocket protocol.",
        servers: [{ $ref: "#/servers/api" }],
        parameters: { id: { description: "The note's id (UUID)." } },
        messages,
        bindings: { ws: { method: "GET", query: ticketQuerySchema(), bindingVersion: "0.1.0" } },
      },
    },
    operations: {
      receiveSync: {
        action: "receive",
        title: "Client sends document sync",
        summary: "Sync handshake and edits from the client. Edits are applied and relayed to the other clients.",
        channel: { $ref: "#/channels/noteSync" },
        messages: syncMessages,
      },
      sendSync: {
        action: "send",
        title: "Server sends document sync",
        summary: "Sync step 1 right after connecting, answers to the client's step 1, and other clients' edits.",
        channel: { $ref: "#/channels/noteSync" },
        messages: syncMessages,
      },
      receiveAwareness: {
        action: "receive",
        title: "Client sends presence",
        channel: { $ref: "#/channels/noteSync" },
        messages: [channelMessage("awareness")],
      },
      sendAwareness: {
        action: "send",
        title: "Server sends presence",
        summary: "Current presence right after connecting, then every change, including the client's own.",
        channel: { $ref: "#/channels/noteSync" },
        messages: [channelMessage("awareness")],
      },
      receiveQueryAwareness: {
        action: "receive",
        title: "Client asks for presence",
        channel: { $ref: "#/channels/noteSync" },
        messages: [channelMessage("queryAwareness")],
      },
    },
  };
}
