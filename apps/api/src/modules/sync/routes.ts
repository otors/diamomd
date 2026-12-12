import {
  noteNotFoundErrorSchema,
  noteParamsSchema,
  syncQuerySchema,
  syncTicketResponseSchema,
} from "@diamomd/shared/notes";
import { NotFound, Unauthorized } from "@diamomd/sync";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import type { WebSocket } from "ws";
import { fastifyErrorSchema } from "../../util/fastify-error-schema.js";
import { notFound } from "../notes/routes.js";
import { getViewerId } from "../../util/auth/viewer.js";
import { extractGrants } from "../access/grants.js";
import { canOpenSyncDocument, checkSyncDocumentAccess } from "./access.js";
import { buildSyncAsyncApi } from "./asyncapi.js";

function rejectSocket(socket: WebSocket, code: number, reason: string): void {
  socket.close(code, reason);
}

export const syncRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get("/docs/asyncapi.json", { schema: { hide: true } }, async (request) =>
    buildSyncAsyncApi({ host: request.host, secure: request.protocol === "https" }),
  );

  fastify.post(
    "/notes/:id/sync-ticket",
    {
      schema: {
        tags: ["Sync"],
        summary: "Get a ticket to open a note's sync connection",
        description:
          "Returns a short-lived, single-use ticket for the note's sync WebSocket. " +
          "Request a new one for every connection attempt, reconnects included.",
        params: noteParamsSchema,
        response: {
          200: syncTicketResponseSchema,
          400: fastifyErrorSchema,
          404: noteNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await canOpenSyncDocument(fastify.db, id, await getViewerId(request), extractGrants(request))))
        return reply.code(404).send(notFound);
      const { ticket, expiresAt } = fastify.syncTickets.issue(id);
      return { ticket, expiresAt: expiresAt.toISOString() };
    },
  );

  fastify.get(
    "/sync/:id",
    {
      websocket: true,
      // @fastify/websocket hides this route from OpenAPI; it is documented in /api/docs/asyncapi.json.
      schema: {
        params: noteParamsSchema,
        querystring: syncQuerySchema,
        response: {
          400: fastifyErrorSchema,
        },
      },
    },
    async (socket, request) => {
      const { id } = request.params;
      const { ticket } = request.query;
      if (ticket === undefined || !fastify.syncTickets.consume(ticket, id)) {
        rejectSocket(socket, Unauthorized.code, Unauthorized.reason);
        return;
      }

      const pendingMessages: Buffer[] = [];
      let closedEarly = false;
      const onEarlyMessage = (data: unknown) => {
        if (Buffer.isBuffer(data)) pendingMessages.push(data);
      };
      const onEarlyClose = () => {
        closedEarly = true;
      };
      socket.on("message", onEarlyMessage);
      socket.on("close", onEarlyClose);

      const access = await checkSyncDocumentAccess(fastify.db, id, await getViewerId(request), extractGrants(request));
      socket.off("message", onEarlyMessage);
      socket.off("close", onEarlyClose);

      if (closedEarly || socket.readyState !== socket.OPEN) return;
      if (access === "not_found") {
        rejectSocket(socket, NotFound.code, NotFound.reason);
        return;
      }

      const syncSocket = {
        send: (data: Uint8Array) => {
          if (socket.readyState === socket.OPEN) socket.send(data);
        },
        close: (code?: number, reason?: string) => socket.close(code, reason),
      };
      const connection =
        access === "read"
          ? fastify.sync.handleConnection(syncSocket, id, { readOnly: true })
          : fastify.sync.handleConnection(syncSocket, id);
      socket.on("message", (data) => {
        if (Buffer.isBuffer(data)) connection.handleMessage(data);
      });
      socket.on("close", () => connection.handleClose());
      socket.on("error", (error) => request.log.warn({ err: error }, "Sync socket error"));
      for (const data of pendingMessages) connection.handleMessage(data);
    },
  );
};
