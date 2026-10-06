import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { password, type PasswordHasher } from "../util/password.js";

declare module "fastify" {
  interface FastifyInstance {
    password: PasswordHasher;
  }
}

async function passwordPlugin(fastify: FastifyInstance) {
  fastify.decorate("password", password);
}

export default fp(passwordPlugin);
