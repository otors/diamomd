import { parseEncodedPath } from "@diamomd/shared/names";
import {
  invalidPathErrorSchema,
  noteNotFoundErrorSchema,
  noteParamsSchema,
  noteResponseSchema,
  openNoteBodySchema,
  openNoteResponseSchema,
  saveNoteBodySchema,
} from "@diamomd/shared/notes";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { z } from "zod";
import { getNoteText, openAnonymousNote, saveNoteText } from "./service.js";

// Fastify serializes its own errors (validation, body too large) with the route's response
// schema for that status code, so every documented error status must also accept this shape.
const fastifyErrorSchema = z.object({
  statusCode: z.number().int(),
  code: z.string().optional(),
  error: z.string(),
  message: z.string(),
});

const notFound = { error: "NOTE_NOT_FOUND", message: "No anonymous note has this id." } as const;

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
      return openAnonymousNote(fastify.db, parsed.segments);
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
      const note = await getNoteText(fastify.db, request.params.id);
      if (!note) return reply.code(404).send(notFound);
      return note;
    },
  );

  // TEMPORARY(R3): replaced by Yjs persistence.
  fastify.put(
    "/notes/:id/text",
    {
      schema: {
        tags: ["Notes (temporary)"],
        summary: "Save a note's text",
        description:
          "Temporary: replaced by Yjs persistence in R3. Replaces the whole text; the last save wins. " +
          "Bodies larger than the server's body limit are rejected with 413.",
        params: noteParamsSchema,
        body: saveNoteBodySchema,
        response: {
          204: z.null().describe("Saved"),
          400: fastifyErrorSchema,
          404: noteNotFoundErrorSchema,
          413: fastifyErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const saved = await saveNoteText(fastify.db, request.params.id, request.body.text);
      if (!saved) return reply.code(404).send(notFound);
      return reply.code(204).send(null);
    },
  );
};
