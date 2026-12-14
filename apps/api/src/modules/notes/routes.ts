import { parseEncodedPath } from "@diamomd/shared/names";
import {
  invalidPathErrorSchema,
  noteNotFoundErrorSchema,
  noteParamsSchema,
  noteResponseSchema,
  openNoteBodySchema,
  openNoteResponseSchema,
} from "@diamomd/shared/notes";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { z } from "zod";
import { getViewerId } from "../../util/auth/viewer.js";
import { fastifyErrorSchema } from "../../util/fastify-error-schema.js";
import { extractGrants } from "../access/grants.js";
import { notifyChildrenChangedSafe } from "../explorer/notify.js";
import { getNoteText, openAnonymousNote } from "./service.js";

export const notFound = { error: "NOTE_NOT_FOUND", message: "No note has this id." } as const;

export const notesRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post(
    "/notes/anonymous/open",
    {
      schema: {
        tags: ["Notes"],
        summary: "Open an anonymous note by path",
        description:
          "Returns the note at this path, creating it and every missing parent as empty notes. " +
          "Safe to call concurrently: the same path is only ever created once. " +
          "POST on purpose, so link-preview bots and browser prefetch never create notes.",
        body: openNoteBodySchema,
        response: {
          200: openNoteResponseSchema,
          400: z.union([invalidPathErrorSchema, fastifyErrorSchema]),
        },
      },
    },
    async (request, reply) => {
      const parsed = parseEncodedPath(request.body.path);
      if (!parsed.ok) {
        return reply.code(400).send({ error: "INVALID_PATH" as const, ...parsed.error });
      }
      const { note, createdParentIds } = await openAnonymousNote(fastify.db, parsed.segments);
      for (const parentId of createdParentIds) {
        notifyChildrenChangedSafe(fastify, parentId, request.log);
      }
      return note;
    },
  );

  fastify.get(
    "/notes/:id",
    {
      schema: {
        tags: ["Notes"],
        summary: "Read a note",
        params: noteParamsSchema,
        response: {
          200: noteResponseSchema,
          400: fastifyErrorSchema,
          404: noteNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const note = await getNoteText(fastify.db, request.params.id, await getViewerId(request), extractGrants(request));
      if (!note) return reply.code(404).send(notFound);
      return note;
    },
  );
};
