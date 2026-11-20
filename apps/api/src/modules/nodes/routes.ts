import {
  nameConflictErrorSchema,
  nodeNotFoundErrorSchema,
  nodeParamsSchema,
  renameNodeBodySchema,
  renameNodeResponseSchema,
} from "@diamomd/shared/vaults";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { z } from "zod";
import { renameNode } from "./service.js";

const fastifyErrorSchema = z.object({
  statusCode: z.number().int(),
  code: z.string().optional(),
  error: z.string(),
  message: z.string(),
});

const nodeNotFound = { error: "NODE_NOT_FOUND", message: "No anonymous node has this id." } as const;

export const nodeRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.patch(
    "/nodes/:nodeId",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Rename an anonymous note or folder",
        description: "Renames a note or folder inside an anonymous vault. Vault root nodes cannot be renamed here.",
        params: nodeParamsSchema,
        body: renameNodeBodySchema,
        response: {
          200: renameNodeResponseSchema,
          400: fastifyErrorSchema,
          404: nodeNotFoundErrorSchema,
          409: nameConflictErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await renameNode(fastify.db, request.params.nodeId, request.body.name);
      if (result.status === "not_found") return reply.code(404).send(nodeNotFound);
      if (result.status === "conflict") {
        return reply.code(409).send({
          error: "NAME_CONFLICT" as const,
          message: "A sibling with this name already exists.",
        });
      }
      return result.node;
    },
  );
};
