import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { authRoutes } from "./auth/routes.js";
import { notesRoutes } from "./notes/routes.js";
import { syncRoutes } from "./sync/routes.js";
import { vaultRoutes } from "./vaults/routes.js";

async function appRoutes(fastify: FastifyInstance) {
  fastify.register(authRoutes);
  fastify.register(notesRoutes);
  fastify.register(syncRoutes);
  fastify.register(vaultRoutes);
}

export default fp(appRoutes);
