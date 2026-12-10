import { API_PREFIX, APP_NAME } from "@diamomd/shared";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "@fastify/type-provider-zod";
import Fastify, { type FastifyBaseLogger, type FastifyReply } from "fastify";
import { BODY_LIMIT_BYTES } from "./config/constants.js";
import appRoutes from "./modules/routes.js";
import dbPlugin from "./plugins/db.js";
import openApiPlugin from "./plugins/openapi.js";
import passwordPlugin from "./plugins/password.js";
import syncPlugin from "./plugins/sync.js";
import { logger as loggerInstance } from "./util/logger.js";

export async function buildApp(options: { loggerInstance?: FastifyBaseLogger } = {}) {
  const app = Fastify({
    loggerInstance: options.loggerInstance ?? loggerInstance,
    bodyLimit: BODY_LIMIT_BYTES,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(openApiPlugin);
  await app.register(dbPlugin);
  await app.register(passwordPlugin);
  await app.register(syncPlugin);

  await app.register(appRoutes);

  app.get(API_PREFIX, async (_, res: FastifyReply) => {
    await res.code(200).send({ app: APP_NAME });
  });

  app.get(`${API_PREFIX}/health`, { schema: { description: "Health check" } }, async (_, res: FastifyReply) => {
    await res.code(200).send("Healthy");
  });

  return app;
}
