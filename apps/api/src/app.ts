import { APP_NAME } from "@diamomd/shared";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "@fastify/type-provider-zod";
import Fastify, { type FastifyReply } from "fastify";
import { logger } from "@/util/logging.js";
import openApiPlugin from "@/plugins/open-api.js";
import dbPlugin from "@/plugins/db.js";

export async function buildApp() {
  const app = Fastify({ logger }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(openApiPlugin);
  await app.register(dbPlugin);

  app.get("/", async (_, res: FastifyReply) => {
    await res.code(200).send({ app: APP_NAME });
  });

  app.get("/health", { schema: { description: "Health check" } }, async (_, res: FastifyReply) => {
    await res.code(200).send("Healthy");
  });

  return app;
}
