import { parseEncodedPath } from "@diamomd/shared/names";
import { invalidPathErrorSchema, openVaultBodySchema, openVaultResponseSchema } from "@diamomd/shared/vaults";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { z } from "zod";
import { openVault } from "./service.js";

const fastifyErrorSchema = z.object({
  statusCode: z.number().int(),
  code: z.string().optional(),
  error: z.string(),
  message: z.string(),
});

export const vaultRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post(
    "/vaults/open",
    {
      schema: {
        tags: ["Vaults"],
        summary: "Open an anonymous vault by name",
        description:
          "Returns the anonymous root vault for this name, creating it when missing. " +
          "Safe to call concurrently: the same vault is only ever created once.",
        body: openVaultBodySchema,
        response: {
          200: openVaultResponseSchema,
          400: z.union([invalidPathErrorSchema, fastifyErrorSchema]),
        },
      },
    },
    async (request, reply) => {
      const parsed = parseEncodedPath(request.body.name);
      if (!parsed.ok) {
        return reply.code(400).send({ error: "INVALID_PATH" as const, ...parsed.error });
      }
      const [segment] = parsed.segments;
      if (!segment || parsed.segments.length !== 1) {
        return reply.code(400).send({
          error: "INVALID_PATH" as const,
          code: "invalid_character" as const,
          message: 'The name cannot contain "/".',
        });
      }
      return openVault(fastify.db, segment);
    },
  );
};
