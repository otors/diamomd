import { createDb, type Database } from "@/db/index.js";
import fp from "fastify-plugin";

export default fp(async (fastify) => {
  const db = createDb(fastify.log);

  fastify.decorate("db", db);

  fastify.addHook("onClose", async () => {
    await db.$client.end();
  });
});

declare module "fastify" {
  interface FastifyInstance {
    db: Database;
  }
}
