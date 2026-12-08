import { MAX_SEGMENTS } from "@diamomd/shared/names";
import {
  createNodeBodySchema,
  forbiddenErrorSchema,
  invalidPathErrorSchema,
  nameConflictErrorSchema,
  nodeNotFoundErrorSchema,
  nodeParamsSchema,
  renameNodeBodySchema,
  renameNodeResponseSchema,
  unauthenticatedErrorSchema,
  vaultNodeSchema,
} from "@diamomd/shared/vaults";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { z } from "zod";
import { getViewerId } from "../../util/auth/viewer.js";
import { createOwnedNode, deleteNode, renameNode } from "./service.js";

const fastifyErrorSchema = z.object({
  statusCode: z.number().int(),
  code: z.string().optional(),
  error: z.string(),
  message: z.string(),
});

const nodeNotFound = { error: "NODE_NOT_FOUND", message: "No anonymous node has this id." } as const;

export const nodeRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post(
    "/nodes",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Create an owned Treasure or note",
        description:
          "Creates a node under `parentId`, owned by the parent's owner, or a Treasure at the top level of the " +
          "signed-in user's profile when `parentId` is null. Only the owner may create. " +
          "Returns 409 if something with this name already exists at that level for that owner.",
        body: createNodeBodySchema,
        response: {
          200: vaultNodeSchema,
          400: z.union([invalidPathErrorSchema, fastifyErrorSchema]),
          401: unauthenticatedErrorSchema,
          403: forbiddenErrorSchema,
          404: nodeNotFoundErrorSchema,
          409: nameConflictErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const viewerId = await getViewerId(request);
      if (!viewerId) {
        return reply
          .code(401)
          .send({ error: "UNAUTHENTICATED" as const, message: "Sign in to create Treasures and notes." });
      }

      const result = await createOwnedNode(fastify.db, viewerId, request.body);
      switch (result.status) {
        case "ok":
          return result.node;
        case "parent_not_found":
          return reply.code(404).send({ error: "NODE_NOT_FOUND" as const, message: "No owned node has this id." });
        case "forbidden":
          return reply
            .code(403)
            .send({ error: "FORBIDDEN" as const, message: "Only the owner can create notes here." });
        case "too_deep":
          return reply.code(400).send({
            error: "INVALID_PATH" as const,
            code: "too_many_segments" as const,
            message: `The path has too many levels (maximum ${MAX_SEGMENTS}).`,
          });
        case "conflict":
          return reply.code(409).send({
            error: "NAME_CONFLICT" as const,
            message: "Something with this name already exists here.",
          });
      }
    },
  );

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

  fastify.delete(
    "/nodes/:nodeId",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Delete an anonymous note or folder",
        description:
          "Deletes a note or folder and all of its descendants inside an anonymous vault. Vault root nodes cannot be deleted here.",
        params: nodeParamsSchema,
        response: {
          204: z.null().describe("Deleted"),
          400: fastifyErrorSchema,
          404: nodeNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const deleted = await deleteNode(fastify.db, request.params.nodeId);
      if (!deleted) return reply.code(404).send(nodeNotFound);
      return reply.code(204).send(null);
    },
  );
};
