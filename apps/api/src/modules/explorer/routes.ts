import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { getViewerId } from "../../util/auth/viewer.js";
import { extractGrants } from "../access/grants.js";
import { resolveAccess } from "../access/resolve.js";
import { loadNodeAccessState } from "../access/service.js";
import type { SecretGrant } from "../access/types.js";

export const explorerRoutes: FastifyPluginAsyncZod = async (fastify) => {
  const authorize = async (nodeId: string, viewerId: string | null, grants: SecretGrant[]) => {
    const state = await loadNodeAccessState(fastify.db, nodeId);
    if (state.kind === "missing") return false;
    // Anonymous vaults have no visibility restrictions (anyone with the link can read and edit).
    if (state.kind === "anonymous") return true;
    return resolveAccess({ userId: viewerId, grants }, state.chain).level !== "none";
  };

  fastify.get(
    "/explorer/live",
    {
      websocket: true,
      schema: { hide: true },
    },
    async (socket, request) => {
      const pendingMessages: Array<Buffer | string> = [];
      let closedEarly = false;

      const onEarlyMessage = (data: unknown) => {
        if (Buffer.isBuffer(data) || typeof data === "string") pendingMessages.push(data);
      };
      const onEarlyClose = () => {
        closedEarly = true;
      };
      socket.on("message", onEarlyMessage);
      socket.on("close", onEarlyClose);

      const viewerId = await getViewerId(request);
      const grants = extractGrants(request);

      socket.off("message", onEarlyMessage);
      socket.off("close", onEarlyClose);

      if (closedEarly || socket.readyState !== socket.OPEN) return;

      const client = fastify.explorerLive.registerClient({
        socket: {
          send: (data: string) => {
            if (socket.readyState === socket.OPEN) socket.send(data);
          },
          close: (code?: number, reason?: string) => socket.close(code, reason),
        },
        viewerId,
        grants,
        ip: request.ip,
      });

      if (!client) return;

      let queue: Promise<void> = Promise.resolve();
      const enqueue = (raw: Buffer | string) => {
        queue = queue
          .then(() => fastify.explorerLive.handleRawMessage(client, raw, authorize))
          .catch((error: unknown) => {
            request.log.warn({ err: error }, "Explorer live message handling failed");
          });
      };

      socket.on("message", (data) => {
        if (Buffer.isBuffer(data) || typeof data === "string") enqueue(data);
      });
      socket.on("close", () => fastify.explorerLive.unregisterClient(client));
      socket.on("error", (error) => {
        request.log.warn({ err: error }, "Explorer live socket error");
        fastify.explorerLive.unregisterClient(client);
      });

      for (const raw of pendingMessages) enqueue(raw);
    },
  );
};
