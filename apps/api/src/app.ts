import { API_PREFIX, APP_NAME } from "@diamomd/shared";
import cookie from "@fastify/cookie";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "@fastify/type-provider-zod";
import Fastify, { type FastifyBaseLogger, type FastifyReply } from "fastify";
import { BODY_LIMIT_BYTES } from "./config/constants.js";
import env from "./config/env.js";
import { ResolveLimiter } from "./modules/access/resolve-limiter.js";
import { UnlockLimiter } from "./modules/access/unlock-limiter.js";
import { ExplorerLiveHub } from "./modules/explorer/hub.js";
import appRoutes from "./modules/routes.js";
import dbPlugin from "./plugins/db.js";
import openApiPlugin from "./plugins/openapi.js";
import passwordPlugin from "./plugins/password.js";
import syncPlugin from "./plugins/sync.js";
import { logger as loggerInstance } from "./util/logger.js";

export async function buildApp(
  options: {
    loggerInstance?: FastifyBaseLogger;
    trustProxy?: boolean | number;
    unlockLimiter?: UnlockLimiter;
    resolveLimiter?: ResolveLimiter;
    explorerLive?: ExplorerLiveHub;
  } = {},
) {
  const trustProxySetting = options.trustProxy ?? env.TRUST_PROXY;
  const trustProxy =
    typeof trustProxySetting === "number"
      ? trustProxySetting > 0
        ? (_addr: string, i: number) => i < trustProxySetting
        : false
      : trustProxySetting;

  const app = Fastify({
    loggerInstance: options.loggerInstance ?? loggerInstance,
    bodyLimit: BODY_LIMIT_BYTES,
    trustProxy,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate("unlockLimiter", options.unlockLimiter ?? new UnlockLimiter());
  app.decorate("resolveLimiter", options.resolveLimiter ?? new ResolveLimiter());
  app.decorate("explorerLive", options.explorerLive ?? new ExplorerLiveHub());
  await app.register(cookie);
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
