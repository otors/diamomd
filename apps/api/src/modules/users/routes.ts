import { userNotFoundErrorSchema, userProfileParamsSchema, userProfileResponseSchema } from "@diamomd/shared/users";
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../../config/auth.js";
import { canCreateTreasure } from "./access.js";
import { findUserByUsername, listTreasures } from "./service.js";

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

      const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
      const treasures = await listTreasures(fastify.db, user.id);

      return {
        user: { username: user.username, displayUsername: user.displayUsername },
        treasures,
        canCreateTreasure: canCreateTreasure(session?.user.id ?? null, user.id),
      };
    },
  );
};
