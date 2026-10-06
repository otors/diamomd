import db, { type DrizzleDatabase } from "../db/client.js";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

declare module "fastify" {
  interface FastifyInstance {
    db: DrizzleDatabase;
  }
}

async function dbPlugin(fastify: FastifyInstance) {
  fastify.decorate("db", db);

  fastify.addHook("onClose", async () => {
    try {
      await db.$client.end();
      fastify.log.info("Database connection closed");
    } catch (err) {
      fastify.log.error(err, "Error closing the Database connection");
    }
  });
}

export default fp(dbPlugin);
