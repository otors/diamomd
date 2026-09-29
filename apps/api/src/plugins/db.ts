import { createDb, type DrizzleDatabase } from "@/db/client.js";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

declare module "fastify" {
  interface FastifyInstance {
    db: DrizzleDatabase;
  }
}

export default fp(async (fastify: FastifyInstance) => {
  const db = createDb(fastify.log);

  fastify.decorate("db", db);

  fastify.addHook("onClose", async () => {
    await db.$client.end();
    fastify.log.info("Database connection closed");
  });
});
