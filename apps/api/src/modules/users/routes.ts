import { MAX_NAME_BYTES, MAX_PATH_BYTES, MAX_SEGMENTS, parseEncodedPath } from "@diamomd/shared/names";
import { userNotFoundErrorSchema, userProfileParamsSchema, userProfileResponseSchema } from "@diamomd/shared/users";
import {
  invalidPathErrorSchema,
  invalidSecretErrorSchema,
  nodeNotFoundErrorSchema,
  rateLimitedErrorSchema,
  resolvePathQuerySchema,
  resolvePathResponseSchema,
  serviceUnavailableErrorSchema,
  unlockNodeResponseSchema,
  unlockPathBodySchema,
} from "@diamomd/shared/vaults";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import type { FastifyReply } from "fastify";
import { z } from "zod";
import { getViewerId } from "../../util/auth/viewer.js";
import { fastifyErrorSchema } from "../../util/fastify-error-schema.js";
import { buildGrantsCookieValue, extractGrants, GRANT_COOKIE_NAME, GRANT_COOKIE_OPTIONS } from "../access/grants.js";
import { verifySecretForResolved } from "../access/service.js";
import { canCreateTreasure } from "./access.js";
import { findUserByUsername, listTreasures, preparePathUnlock, resolveUserPath } from "./service.js";

const treasureResolveParamsSchema = userProfileParamsSchema.extend({
  treasure: z
    .string()
    .min(1)
    .max(MAX_NAME_BYTES * 3),
});

const pathNotFound = { error: "NODE_NOT_FOUND" as const, message: "No owned node has this path." };

function parseTreasureAndSubpath(
  rawTreasure: string,
  rawPath: string | undefined,
  reply: FastifyReply,
): string[] | null {
  const treasureParsed = parseEncodedPath(rawTreasure);
  if (!treasureParsed.ok) {
    void reply.code(400).send({ error: "INVALID_PATH" as const, ...treasureParsed.error });
    return null;
  }
  if (treasureParsed.segments.length !== 1) {
    void reply.code(400).send({
      error: "INVALID_PATH" as const,
      code: "invalid_character" as const,
      message: 'The name cannot contain "/".',
    });
    return null;
  }

  if (!rawPath) return [treasureParsed.segments[0]!.name];
  if (rawPath.length > MAX_PATH_BYTES * 3) {
    void reply.code(400).send({
      error: "INVALID_PATH" as const,
      code: "path_too_long" as const,
      message: "The path is too long.",
    });
    return null;
  }

  const pathParsed = parseEncodedPath(rawPath);
  if (!pathParsed.ok) {
    void reply.code(400).send({ error: "INVALID_PATH" as const, ...pathParsed.error });
    return null;
  }
  if (1 + pathParsed.segments.length > MAX_SEGMENTS) {
    void reply.code(400).send({
      error: "INVALID_PATH" as const,
      code: "too_many_segments" as const,
      message: `The path has too many levels (maximum ${MAX_SEGMENTS}).`,
    });
    return null;
  }

  return [treasureParsed.segments[0]!.name, ...pathParsed.segments.map((s) => s.name)];
}

export const userRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.get(
    "/users/:username",
    {
      schema: {
        tags: ["Users"],
        summary: "Get a user's public profile and Treasures",
        description: "Looks the user up by username in any casing. Never creates anything.",
        params: userProfileParamsSchema,
        response: {
          200: userProfileResponseSchema,
          404: userNotFoundErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const user = await findUserByUsername(fastify.db, request.params.username);
      if (!user) {
        return reply.code(404).send({ error: "USER_NOT_FOUND" as const, message: "No user has this username." });
      }

      const viewerId = await getViewerId(request);
      const treasures = await listTreasures(fastify.db, user.id, viewerId, extractGrants(request));

      return {
        user: { username: user.username, displayUsername: user.displayUsername },
        treasures,
        canCreateTreasure: canCreateTreasure(viewerId, user.id),
      };
    },
  );

  fastify.get(
    "/users/:username/treasures/:treasure/resolve",
    {
      schema: {
        tags: ["Users"],
        summary: "Resolve an owned Treasure path without leaking hidden structure",
        params: treasureResolveParamsSchema,
        querystring: resolvePathQuerySchema,
        response: {
          200: resolvePathResponseSchema,
          400: z.union([invalidPathErrorSchema, fastifyErrorSchema]),
          404: nodeNotFoundErrorSchema,
          429: rateLimitedErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const limitCheck = fastify.resolveLimiter.consume(request.ip);
      if (!limitCheck.allowed) {
        reply.header("retry-after", String(limitCheck.retryAfterSeconds));
        return reply.code(429).send({
          error: "RATE_LIMITED" as const,
          message: "Too many path resolution requests. Try again later.",
          retryAfterSeconds: limitCheck.retryAfterSeconds,
        });
      }

      const canonicalSegments = parseTreasureAndSubpath(request.params.treasure, request.query.path, reply);
      if (!canonicalSegments) return;

      const viewerId = await getViewerId(request);
      const grants = extractGrants(request);
      const result = await resolveUserPath(fastify.db, {
        username: request.params.username,
        canonicalSegments,
        viewerId,
        grants,
      });

      if (result.status === "not_found") return reply.code(404).send(pathNotFound);
      return result;
    },
  );

  fastify.post(
    "/users/:username/treasures/:treasure/unlock",
    {
      schema: {
        tags: ["Users"],
        summary: "Verify a secret by path to unlock the governing node",
        params: treasureResolveParamsSchema,
        body: unlockPathBodySchema,
        response: {
          200: unlockNodeResponseSchema,
          400: z.union([invalidPathErrorSchema, fastifyErrorSchema]),
          401: invalidSecretErrorSchema,
          429: rateLimitedErrorSchema,
          503: serviceUnavailableErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const canonicalSegments = parseTreasureAndSubpath(request.params.treasure, request.body.path, reply);
      if (!canonicalSegments) return;

      const viewerId = await getViewerId(request);
      const grants = extractGrants(request);
      const prepared = await preparePathUnlock(fastify.db, {
        username: request.params.username,
        canonicalSegments,
        viewerId,
        grants,
      });

      const clientIp = request.ip;
      const limitCheck = fastify.unlockLimiter.check(prepared.limitKey, clientIp);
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
        const result = await verifySecretForResolved(fastify.db, fastify.password, {
          chain: prepared.chain,
          resolved: prepared.resolved,
          secret: request.body.secret,
        });
        if (result.status === "invalid") {
          const remainingAttempts = fastify.unlockLimiter.recordFailure(prepared.limitKey, clientIp);
          return reply.code(401).send({
            error: "INVALID_SECRET" as const,
            message: "The secret is incorrect.",
            remainingAttempts,
          });
        }

        const cookieValue = buildGrantsCookieValue(grants, result.grant);
        reply.setCookie(GRANT_COOKIE_NAME, cookieValue, GRANT_COOKIE_OPTIONS);
        return { level: result.grant.level };
      } finally {
        releaseSlot();
      }
    },
  );
};
