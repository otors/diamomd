import {
  invalidSyncTicketErrorSchema,
  noteNotFoundErrorSchema,
  noteParamsSchema,
  syncQuerySchema,
  syncTicketResponseSchema,
} from "@diamomd/shared/notes";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { fastifyErrorSchema } from "../../util/fastify-error-schema.js";
import { notFound } from "../notes/routes.js";
import { getViewerId } from "../../util/auth/viewer.js";
import { canOpenSyncDocument } from "./access.js";
import { buildSyncAsyncApi } from "./asyncapi.js";

const invalidTicket = {
  error: "INVALID_SYNC_TICKET",
  message: "The sync ticket is missing, already used, expired or for another note.",
} as const;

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
      if (!(await canOpenSyncDocument(fastify.db, id, await getViewerId(request))))
        return reply.code(404).send(notFound);
      const { ticket, expiresAt } = fastify.syncTickets.issue(id);
      return { ticket, expiresAt: expiresAt.toISOString() };
    },
  );

  fastify.get(
    "/sync/:id",
    {
      websocket: true,
      // @fastify/websocket hides this route from OpenAPI; it is documented in /docs/asyncapi.json.
      schema: {
        params: noteParamsSchema,
        querystring: syncQuerySchema,
        response: {
          400: fastifyErrorSchema,
          401: invalidSyncTicketErrorSchema,
          404: noteNotFoundErrorSchema,
        },
      },
      // preHandler, not preValidation: it needs the validated id, and still runs before the upgrade.
      preHandler: async (request, reply) => {
        const { id } = request.params;
        const { ticket } = request.query;
        if (ticket === undefined || !fastify.syncTickets.consume(ticket, id)) {
          return reply.code(401).send(invalidTicket);
        }
        if (!(await canOpenSyncDocument(fastify.db, id, await getViewerId(request))))
          return reply.code(404).send(notFound);
      },
    },
    (socket, request) => {
      const connection = fastify.sync.handleConnection(
        {
          send: (data) => {
            if (socket.readyState === socket.OPEN) socket.send(data);
          },
          close: (code, reason) => socket.close(code, reason),
        },
        request.params.id,
      );
      socket.on("message", (data) => {
        if (Buffer.isBuffer(data)) connection.handleMessage(data);
      });
      socket.on("close", () => connection.handleClose());
      socket.on("error", (error) => request.log.warn({ err: error }, "Sync socket error"));
    },
  );
};
