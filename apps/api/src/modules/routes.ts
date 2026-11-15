import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { authRoutes } from "./auth/routes.js";
import { notesRoutes } from "./notes/routes.js";

async function appRoutes(fastify: FastifyInstance) {
  fastify.register(authRoutes);
  fastify.register(notesRoutes);
}

export default fp(appRoutes);
