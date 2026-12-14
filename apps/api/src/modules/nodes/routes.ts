import { MAX_SEGMENTS } from "@diamomd/shared/names";
import { userNotFoundErrorSchema } from "@diamomd/shared/users";
import {
  type AccessMode,
  allowlistConflictErrorSchema,
  createNodeBodySchema,
  forbiddenErrorSchema,
  invalidPathErrorSchema,
  invalidSecretErrorSchema,
  listVaultNodesResponseSchema,
  nameConflictErrorSchema,
  nodeAccessResponseSchema,
  nodeAccessSettingsResponseSchema,
  nodeAccessTreeResponseSchema,
  nodeAllowlistParamsSchema,
  nodeNotFoundErrorSchema,
  nodeParamsSchema,
  nodeSecretParamsSchema,
  rateLimitedErrorSchema,
  renameNodeBodySchema,
  renameNodeResponseSchema,
  secretConflictErrorSchema,
  serviceUnavailableErrorSchema,
  setNodeAccessBodySchema,
  setNodeSecretBodySchema,
  unauthenticatedErrorSchema,
  unlockNodeBodySchema,
  unlockNodeResponseSchema,
  vaultNodeSchema,
} from "@diamomd/shared/vaults";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { z } from "zod";
import { getViewerId } from "../../util/auth/viewer.js";
import { buildGrantsCookieValue, extractGrants, GRANT_COOKIE_NAME, GRANT_COOKIE_OPTIONS } from "../access/grants.js";
import { notifyAccessChangedSafe, notifyChildrenChangedSafe } from "../explorer/notify.js";
import {
  addAllowlistUser,
  clearNodeMode,
  getNodeAccessSettings,
  getNodeAccessTree,
  removeAllowlistUser,
  removeNodeSecret,
  setNodeMode,
  setNodeSecret,
  verifyNodeSecret,
} from "../access/service.js";
import { createOwnedNode, deleteNode, listNodeChildren, renameNode } from "./service.js";

const fastifyErrorSchema = z.object({
  statusCode: z.number().int(),
  code: z.string().optional(),
  error: z.string(),
  message: z.string(),
});

const nodeNotFound = { error: "NODE_NOT_FOUND", message: "No anonymous node has this id." } as const;
const ownedNodeNotFound = { error: "NODE_NOT_FOUND", message: "No owned node has this id." } as const;
const notOwner = { error: "FORBIDDEN", message: "Only the owner can change who has access." } as const;
const notOwnerView = { error: "FORBIDDEN", message: "Only the owner can view access settings." } as const;
const signInToChangeAccess = { error: "UNAUTHENTICATED", message: "Sign in to change who has access." } as const;
const signInToViewAccess = { error: "UNAUTHENTICATED", message: "Sign in to view access settings." } as const;
const userNotFound = { error: "USER_NOT_FOUND", message: "No user has this username." } as const;

function notForMode(mode: AccessMode, readWriteOnly: string) {
  return mode === "public_write" ? "Everyone can already edit a public read-write node." : readWriteOnly;
}

export const nodeRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.post(
    "/nodes",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Create an owned Treasure or note",
        description:
          "Creates a node under `parentId`, owned by the parent's owner, or a Treasure at the top level of the " +
          "signed-in user's profile when `parentId` is null. Creating under a parent needs write access to it. " +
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
      if (!viewerId && request.body.parentId === null) {
        return reply.code(401).send({ error: "UNAUTHENTICATED" as const, message: "Sign in to create Treasures." });
      }

      const result = await createOwnedNode(fastify.db, viewerId, request.body, extractGrants(request));
      switch (result.status) {
        case "ok":
          notifyChildrenChangedSafe(fastify, result.node.parentId, request.log);
          return result.node;
        case "parent_not_found":
          return reply.code(404).send(ownedNodeNotFound);
        case "forbidden":
          return reply.code(403).send({ error: "FORBIDDEN" as const, message: "You don't have write access here." });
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

  fastify.get(
    "/nodes/:nodeId/children",
    {
      schema: {
        tags: ["Nodes"],
        summary: "List accessible direct children of an owned node",
        description:
          "Returns direct children of an owned node that the requester may access. " +
          "Missing, anonymous, and inaccessible parents answer 404.",
        params: nodeParamsSchema,
        response: {
          200: listVaultNodesResponseSchema,
          400: fastifyErrorSchema,
          404: nodeNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const nodes = await listNodeChildren(
        fastify.db,
        request.params.nodeId,
        await getViewerId(request),
        extractGrants(request),
      );
      if (!nodes) return reply.code(404).send(ownedNodeNotFound);
      return { nodes };
    },
  );

  fastify.get(
    "/nodes/:nodeId/access",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Get an owned node's access settings",
        description:
          "Returns the node's own settings (or null if it inherits), the effective settings from its governing " +
          "node (or public_read default), and the governing node itself. Owner only. Secrets are never returned; " +
          "only whether each level is set. Anonymous and hidden nodes answer 404.",
        params: nodeParamsSchema,
        response: {
          200: nodeAccessSettingsResponseSchema,
          401: unauthenticatedErrorSchema,
          403: forbiddenErrorSchema,
          404: nodeNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const viewerId = await getViewerId(request);
      if (!viewerId) return reply.code(401).send(signInToViewAccess);

      const result = await getNodeAccessSettings(fastify.db, viewerId, request.params.nodeId);
      if (result.status === "not_found") return reply.code(404).send(ownedNodeNotFound);
      if (result.status === "forbidden") return reply.code(403).send(notOwnerView);
      return result.settings;
    },
  );

  fastify.get(
    "/nodes/:nodeId/access/tree",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Get the Treasure tree with effective access mode and source per node",
        description:
          "Returns all nodes in the requested node's Treasure with each node's effective access mode and whether " +
          "it is own, inherited, or default. Owner only. Never returns allowlists, secrets, or hashes. " +
          "Anonymous and hidden nodes answer 404.",
        params: nodeParamsSchema,
        response: {
          200: nodeAccessTreeResponseSchema,
          401: unauthenticatedErrorSchema,
          403: forbiddenErrorSchema,
          404: nodeNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const viewerId = await getViewerId(request);
      if (!viewerId) return reply.code(401).send(signInToViewAccess);

      const result = await getNodeAccessTree(fastify.db, viewerId, request.params.nodeId);
      if (result.status === "not_found") return reply.code(404).send(ownedNodeNotFound);
      if (result.status === "forbidden") return reply.code(403).send(notOwnerView);
      return result.tree;
    },
  );

  fastify.put(
    "/nodes/:nodeId/access",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Set an owned node's access mode",
        description:
          "Gives the node its own mode, replacing the one it inherited; nodes below it without settings inherit it. " +
          "Owner only. Anonymous nodes are always public read-write and have no settings: they answer 404.",
        params: nodeParamsSchema,
        body: setNodeAccessBodySchema,
        response: {
          200: nodeAccessResponseSchema,
          401: unauthenticatedErrorSchema,
          403: forbiddenErrorSchema,
          404: nodeNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const viewerId = await getViewerId(request);
      if (!viewerId) return reply.code(401).send(signInToChangeAccess);

      const { nodeId } = request.params;
      const { mode } = request.body;
      const result = await setNodeMode(fastify.db, viewerId, nodeId, mode);
      if (result.status === "not_found") return reply.code(404).send(ownedNodeNotFound);
      if (result.status === "forbidden") return reply.code(403).send(notOwner);
      await notifyAccessChangedSafe(fastify, nodeId, request.log);
      return { nodeId, mode };
    },
  );

  fastify.delete(
    "/nodes/:nodeId/access",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Clear an owned node's access mode",
        description:
          "Removes the node's own settings so it inherits from its nearest ancestor with settings again " +
          "(public read-only if none has any). Owner only. Anonymous nodes answer 404.",
        params: nodeParamsSchema,
        response: {
          204: z.null().describe("Cleared"),
          401: unauthenticatedErrorSchema,
          403: forbiddenErrorSchema,
          404: nodeNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const viewerId = await getViewerId(request);
      if (!viewerId) return reply.code(401).send(signInToChangeAccess);

      const result = await clearNodeMode(fastify.db, viewerId, request.params.nodeId);
      if (result.status === "not_found") return reply.code(404).send(ownedNodeNotFound);
      if (result.status === "forbidden") return reply.code(403).send(notOwner);
      await notifyAccessChangedSafe(fastify, request.params.nodeId, request.log);
      return reply.code(204).send(null);
    },
  );

  fastify.put(
    "/nodes/:nodeId/access/secrets/:level",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Set or replace a node's read-only or read-write secret",
        description:
          "Stores the secret hashed; it is never returned. Replacing it ends every unlock made with the old one. " +
          "Owner only. The node needs its own access mode first (409), and the read-only and read-write secrets " +
          "must differ (409). A public read-only node only takes the read-write secret, and a public read-write " +
          "node takes none (409). Anonymous nodes answer 404.",
        params: nodeSecretParamsSchema,
        body: setNodeSecretBodySchema,
        response: {
          204: z.null().describe("Stored"),
          400: fastifyErrorSchema,
          401: unauthenticatedErrorSchema,
          403: forbiddenErrorSchema,
          404: nodeNotFoundErrorSchema,
          409: secretConflictErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const viewerId = await getViewerId(request);
      if (!viewerId) return reply.code(401).send(signInToChangeAccess);

      const { nodeId, level } = request.params;
      const result = await setNodeSecret(fastify.db, fastify.password, viewerId, nodeId, level, request.body.secret);
      switch (result.status) {
        case "ok":
          await notifyAccessChangedSafe(fastify, nodeId, request.log);
          return reply.code(204).send(null);
        case "not_found":
          return reply.code(404).send(ownedNodeNotFound);
        case "forbidden":
          return reply.code(403).send(notOwner);
        case "no_settings":
          return reply.code(409).send({
            error: "SECRET_CONFLICT" as const,
            message: "Give this node its own access mode before adding a secret.",
          });
        case "not_for_mode":
          return reply.code(409).send({
            error: "SECRET_CONFLICT" as const,
            message: notForMode(result.mode, "A public read-only node only takes a read-write secret."),
          });
        case "same_as_other":
          return reply.code(409).send({
            error: "SECRET_CONFLICT" as const,
            message: "The read-only and read-write secrets must be different.",
          });
      }
    },
  );

  fastify.delete(
    "/nodes/:nodeId/access/secrets/:level",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Remove a node's read-only or read-write secret",
        description:
          "Ends every unlock made with it. Owner only. Succeeds when there was no such secret. " +
          "Anonymous nodes answer 404.",
        params: nodeSecretParamsSchema,
        response: {
          204: z.null().describe("Removed"),
          401: unauthenticatedErrorSchema,
          403: forbiddenErrorSchema,
          404: nodeNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const viewerId = await getViewerId(request);
      if (!viewerId) return reply.code(401).send(signInToChangeAccess);

      const { nodeId, level } = request.params;
      const result = await removeNodeSecret(fastify.db, viewerId, nodeId, level);
      if (result.status === "not_found") return reply.code(404).send(ownedNodeNotFound);
      if (result.status === "forbidden") return reply.code(403).send(notOwner);
      await notifyAccessChangedSafe(fastify, nodeId, request.log);
      return reply.code(204).send(null);
    },
  );

  fastify.put(
    "/nodes/:nodeId/access/allowlists/:level/:username",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Add a user to a node's read-only or read-write list",
        description:
          "Owner only. A private node takes both lists, a public read-only node only the read-write list, and a " +
          "public read-write node neither (409). Entries kept from an earlier mode stay stored but give nothing " +
          "until the mode allows them again. A user on both lists gets the higher level. The node needs its own " +
          "access mode first (409), and the username must exist (404). Adding someone already on the list " +
          "succeeds. Anonymous nodes answer 404.",
        params: nodeAllowlistParamsSchema,
        response: {
          204: z.null().describe("Added"),
          400: fastifyErrorSchema,
          401: unauthenticatedErrorSchema,
          403: forbiddenErrorSchema,
          404: z.union([nodeNotFoundErrorSchema, userNotFoundErrorSchema]),
          409: allowlistConflictErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const viewerId = await getViewerId(request);
      if (!viewerId) return reply.code(401).send(signInToChangeAccess);

      const { nodeId, level, username } = request.params;
      const result = await addAllowlistUser(fastify.db, viewerId, nodeId, level, username);
      switch (result.status) {
        case "ok":
          await notifyAccessChangedSafe(fastify, nodeId, request.log);
          return reply.code(204).send(null);
        case "not_found":
          return reply.code(404).send(ownedNodeNotFound);
        case "forbidden":
          return reply.code(403).send(notOwner);
        case "user_not_found":
          return reply.code(404).send(userNotFound);
        case "no_settings":
          return reply.code(409).send({
            error: "ALLOWLIST_CONFLICT" as const,
            message: "Give this node its own access mode before adding people.",
          });
        case "not_for_mode":
          return reply.code(409).send({
            error: "ALLOWLIST_CONFLICT" as const,
            message: notForMode(result.mode, "A public read-only node only takes a read-write list."),
          });
      }
    },
  );

  fastify.delete(
    "/nodes/:nodeId/access/allowlists/:level/:username",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Remove a user from a node's read-only or read-write list",
        description:
          "Owner only. Succeeds when the user wasn't on the list; the username must exist (404). " +
          "Anonymous nodes answer 404.",
        params: nodeAllowlistParamsSchema,
        response: {
          204: z.null().describe("Removed"),
          400: fastifyErrorSchema,
          401: unauthenticatedErrorSchema,
          403: forbiddenErrorSchema,
          404: z.union([nodeNotFoundErrorSchema, userNotFoundErrorSchema]),
        },
      },
    },
    async (request, reply) => {
      const viewerId = await getViewerId(request);
      if (!viewerId) return reply.code(401).send(signInToChangeAccess);

      const { nodeId, level, username } = request.params;
      const result = await removeAllowlistUser(fastify.db, viewerId, nodeId, level, username);
      switch (result.status) {
        case "ok":
          await notifyAccessChangedSafe(fastify, nodeId, request.log);
          return reply.code(204).send(null);
        case "not_found":
          return reply.code(404).send(ownedNodeNotFound);
        case "forbidden":
          return reply.code(403).send(notOwner);
        case "user_not_found":
          return reply.code(404).send(userNotFound);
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
      notifyChildrenChangedSafe(fastify, result.parentId, request.log);
      return result.node;
    },
  );

  fastify.post(
    "/nodes/:nodeId/unlock",
    {
      schema: {
        tags: ["Nodes"],
        summary: "Verify a secret to unlock a node (and its descendants)",
        description:
          "Checks the secret against the governing node's applicable secrets and sets an HttpOnly session " +
          "grant cookie on success. Missing nodes, nodes without secrets, inapplicable levels, and wrong " +
          "secrets all return the same 401 response with remaining attempts.",
        params: nodeParamsSchema,
        body: unlockNodeBodySchema,
        response: {
          200: unlockNodeResponseSchema,
          400: fastifyErrorSchema,
          401: invalidSecretErrorSchema,
          429: rateLimitedErrorSchema,
          503: serviceUnavailableErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { nodeId } = request.params;
      const clientIp = request.ip;
      const limitCheck = fastify.unlockLimiter.check(nodeId, clientIp);
      if (!limitCheck.allowed) {
        reply.header("retry-after", String(limitCheck.retryAfterSeconds));
        return reply.code(429).send({
          error: "RATE_LIMITED" as const,
          message: "Too many incorrect secret attempts. Try again later.",
          retryAfterSeconds: limitCheck.retryAfterSeconds,
        });
      }

      const releaseSlot = fastify.unlockLimiter.tryAcquireSlot();
      if (!releaseSlot) {
        reply.header("retry-after", "1");
        return reply.code(503).send({
          error: "TOO_BUSY" as const,
          message: "Too many secret checks in progress. Try again shortly.",
        });
      }

      try {
        const viewerId = await getViewerId(request);
        const result = await verifyNodeSecret(fastify.db, fastify.password, {
          nodeId,
          viewerId,
          secret: request.body.secret,
          level: request.body.level,
        });
        if (result.status === "invalid") {
          const remainingAttempts = fastify.unlockLimiter.recordFailure(nodeId, clientIp);
          return reply.code(401).send({
            error: "INVALID_SECRET" as const,
            message: "The secret is incorrect.",
            remainingAttempts,
          });
        }

        const cookieValue = buildGrantsCookieValue(extractGrants(request), result.grant);
        reply.setCookie(GRANT_COOKIE_NAME, cookieValue, GRANT_COOKIE_OPTIONS);
        return { level: result.grant.level };
      } finally {
        releaseSlot();
      }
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
      const parentId = await deleteNode(fastify.db, request.params.nodeId);
      if (!parentId) return reply.code(404).send(nodeNotFound);
      notifyChildrenChangedSafe(fastify, parentId, request.log);
      return reply.code(204).send(null);
    },
  );
};
