import { noteNotFoundErrorSchema, noteParamsSchema, syncTicketResponseSchema } from "@diamomd/shared/notes";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { fastifyErrorSchema } from "../../util/fastify-error-schema.js";
import { notFound } from "../notes/routes.js";
import { canOpenSyncDocument } from "./access.js";
import { SyncTicketStore } from "./tickets.js";

export const syncRoutes: FastifyPluginAsyncZod = async (fastify) => {
  const tickets = new SyncTicketStore();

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
      if (!(await canOpenSyncDocument(fastify.db, id))) return reply.code(404).send(notFound);
      const { ticket, expiresAt } = tickets.issue(id);
      return { ticket, expiresAt: expiresAt.toISOString() };
    },
  );
};
