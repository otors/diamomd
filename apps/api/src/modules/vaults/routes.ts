import { MAX_SEGMENTS, parseEncodedPath } from "@diamomd/shared/names";
import {
  createVaultFolderBodySchema,
  createVaultFolderResponseSchema,
  invalidPathErrorSchema,
  listVaultNodesResponseSchema,
  nameConflictErrorSchema,
  openNoteResponseSchema,
  openVaultBodySchema,
  openVaultNoteBodySchema,
  openVaultResponseSchema,
  vaultNotFoundErrorSchema,
  vaultParamsSchema,
} from "@diamomd/shared/vaults";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import type { FastifyReply } from "fastify";
import { z } from "zod";
import { getViewerId } from "../../util/auth/viewer.js";
import { extractGrants } from "../access/grants.js";
import { notifyChildrenChangedSafe } from "../explorer/notify.js";
import { createVaultFolder, listVaultNodes, openVault, openVaultNote } from "./service.js";

const fastifyErrorSchema = z.object({
  statusCode: z.number().int(),
  code: z.string().optional(),
  error: z.string(),
  message: z.string(),
});

const vaultNotFound = { error: "VAULT_NOT_FOUND", message: "No vault has this id." } as const;

function parseVaultRelativePath(rawPath: string, reply: FastifyReply) {
  const parsed = parseEncodedPath(rawPath);
  if (!parsed.ok) {
    void reply.code(400).send({ error: "INVALID_PATH" as const, ...parsed.error });
    return null;
  }
  if (1 + parsed.segments.length > MAX_SEGMENTS) {
    void reply.code(400).send({
      error: "INVALID_PATH" as const,
      code: "too_many_segments" as const,
      message: `The path has too many levels (maximum ${MAX_SEGMENTS}).`,
    });
    return null;
  }
  return parsed.segments;
}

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

  fastify.get(
    "/vaults/:vaultId/nodes",
    {
      schema: {
        tags: ["Vaults"],
        summary: "List all nodes inside a vault",
        description: "Works for anonymous vaults and for Treasures (owned vaults), which anyone may read.",
        params: vaultParamsSchema,
        response: {
          200: listVaultNodesResponseSchema,
          400: fastifyErrorSchema,
          404: vaultNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const nodes = await listVaultNodes(
        fastify.db,
        request.params.vaultId,
        await getViewerId(request),
        extractGrants(request),
      );
      if (!nodes) return reply.code(404).send(vaultNotFound);
      return { nodes };
    },
  );

  fastify.post(
    "/vaults/:vaultId/notes",
    {
      schema: {
        tags: ["Vaults"],
        summary: "Open a note inside an anonymous vault by relative path",
        description:
          "Returns the note at this relative path inside the vault, creating it and every missing parent folder. " +
          "Safe to call concurrently: the same path is only ever created once.",
        params: vaultParamsSchema,
        body: openVaultNoteBodySchema,
        response: {
          200: openNoteResponseSchema,
          400: z.union([invalidPathErrorSchema, fastifyErrorSchema]),
          404: vaultNotFoundErrorSchema,
          409: nameConflictErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const segments = parseVaultRelativePath(request.body.path, reply);
      if (!segments) return;
      const result = await openVaultNote(fastify.db, request.params.vaultId, segments);
      if (result.status === "vault_not_found") return reply.code(404).send(vaultNotFound);
      if (result.status === "conflict") {
        return reply.code(409).send({
          error: "NAME_CONFLICT" as const,
          message: "A folder with this name already exists.",
        });
      }
      for (const parentId of result.createdParentIds) {
        notifyChildrenChangedSafe(fastify, parentId, request.log);
      }
      return result.note;
    },
  );

  fastify.post(
    "/vaults/:vaultId/folders",
    {
      schema: {
        tags: ["Vaults"],
        summary: "Create a folder inside an anonymous vault by relative path",
        description:
          "Creates the folder at this relative path inside the vault along with any missing parent folders. " +
          "Returns 409 if the target already exists as a note.",
        params: vaultParamsSchema,
        body: createVaultFolderBodySchema,
        response: {
          200: createVaultFolderResponseSchema,
          400: z.union([invalidPathErrorSchema, fastifyErrorSchema]),
          404: vaultNotFoundErrorSchema,
          409: nameConflictErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const segments = parseVaultRelativePath(request.body.path, reply);
      if (!segments) return;
      const result = await createVaultFolder(fastify.db, request.params.vaultId, segments);
      if (result.status === "vault_not_found") return reply.code(404).send(vaultNotFound);
      if (result.status === "conflict") {
        return reply.code(409).send({
          error: "NAME_CONFLICT" as const,
          message: "A note with this name already exists.",
        });
      }
      for (const parentId of result.createdParentIds) {
        notifyChildrenChangedSafe(fastify, parentId, request.log);
      }
      return result.folder;
    },
  );
};
