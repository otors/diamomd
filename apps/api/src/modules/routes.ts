import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { authRoutes } from "./auth/routes.js";
import { nodeRoutes } from "./nodes/routes.js";
import { notesRoutes } from "./notes/routes.js";
import { syncRoutes } from "./sync/routes.js";
import { userRoutes } from "./users/routes.js";
import { vaultRoutes } from "./vaults/routes.js";

async function appRoutes(fastify: FastifyInstance) {
  fastify.register(authRoutes);
  fastify.register(nodeRoutes);
  fastify.register(notesRoutes);
  fastify.register(syncRoutes);
  fastify.register(userRoutes);
  fastify.register(vaultRoutes);
}

export default fp(appRoutes);
