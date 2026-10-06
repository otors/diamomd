import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { authRoutes } from "./auth/routes.js";

async function appRoutes(fastify: FastifyInstance) {
  fastify.register(authRoutes);
}

export default fp(appRoutes);
