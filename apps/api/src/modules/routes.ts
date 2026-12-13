import { API_PREFIX } from "@diamomd/shared";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { authRoutes } from "./auth/routes.js";
import { explorerRoutes } from "./explorer/routes.js";
import { nodeRoutes } from "./nodes/routes.js";
import { notesRoutes } from "./notes/routes.js";
import { syncRoutes } from "./sync/routes.js";
import { userRoutes } from "./users/routes.js";
import { vaultRoutes } from "./vaults/routes.js";

async function appRoutes(fastify: FastifyInstance) {
  // No prefix: better-auth routes by its own basePath, which already starts with API_PREFIX.
  fastify.register(authRoutes);
  fastify.register(explorerRoutes, { prefix: API_PREFIX });
  fastify.register(nodeRoutes, { prefix: API_PREFIX });
  fastify.register(notesRoutes, { prefix: API_PREFIX });
  fastify.register(syncRoutes, { prefix: API_PREFIX });
  fastify.register(userRoutes, { prefix: API_PREFIX });
  fastify.register(vaultRoutes, { prefix: API_PREFIX });
}

export default fp(appRoutes);
