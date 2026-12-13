import { SyncServer } from "@diamomd/sync";
import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { BODY_LIMIT_BYTES } from "../config/constants.js";
import type { ExplorerLiveHub } from "../modules/explorer/hub.js";
import { createNotePersistence } from "../modules/sync/persistence.js";
import { SyncTicketStore } from "../modules/sync/tickets.js";

declare module "fastify" {
  interface FastifyInstance {
    sync: SyncServer;
    syncTickets: SyncTicketStore;
    explorerLive: ExplorerLiveHub;
  }
}

const SHUTDOWN_GRACE_MS = 3000;

async function syncPlugin(fastify: FastifyInstance) {
  const sync = new SyncServer({
    persistence: createNotePersistence(fastify.db),
    onError: (err, context) => fastify.log.error({ err, ...context }, "Sync persistence failed"),
  });
  fastify.decorate("sync", sync);
  fastify.decorate("syncTickets", new SyncTicketStore());

  await fastify.register(websocket, {
    options: { maxPayload: BODY_LIMIT_BYTES },
    // preClose runs before every onClose hook, so live documents are saved while the database is still open.
    preClose: async () => {
      fastify.explorerLive?.destroy();
      await sync.destroy();
      const server = fastify.websocketServer;
      for (const client of server.clients) client.close();
      // ws only reports the server closed once every client has answered the close handshake;
      // a client that never answers would hold shutdown for ws's own 30 s timeout.
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      const graceOver = new Promise<"timeout">((resolve) => setTimeout(resolve, SHUTDOWN_GRACE_MS, "timeout").unref());
      if ((await Promise.race([closed, graceOver])) === "timeout") {
        for (const client of server.clients) client.terminate();
      }
      fastify.log.info("Sync connections closed");
    },
  });
}

export default fp(syncPlugin);
