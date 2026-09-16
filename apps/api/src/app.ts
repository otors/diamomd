import { APP_NAME } from "@diamomd/shared";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "@fastify/type-provider-zod";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import logger from "@/util/logger.js";
import openApiPlugin from "@/plugins/open-api.js";

export async function buildApp() {
  const app = Fastify({ logger }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(openApiPlugin);

  app.get("/", async (req: FastifyRequest, res: FastifyReply) => {
    res.code(200).send({ app: APP_NAME });
  });

  app.get("/health", { schema: { description: "Health check" } }, async (_, res: FastifyReply) => {
    res.code(200).send("Healthy");
  });

  return app;
}
