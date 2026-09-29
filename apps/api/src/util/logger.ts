import env from "@/config/env.js";
import type { FastifyServerOptions } from "fastify";

type FastifyCompleteLoggerOptions = NonNullable<FastifyServerOptions["logger"]>;

function envToLogger(): FastifyCompleteLoggerOptions {
  if (env.APP_ENV === "development" || env.APP_ENV === "staging") {
    return {
      level: env.PINO_LOG_LEVEL,
      name: "api",
      base: { service: "Fastify" },
      transport: {
        target: "pino-pretty",
        options: {
          translateTime: "HH:MM:ss Z",
          ignore: "service,pid,hostname,name",
          messageFormat: "[{service}] - {msg}",
        },
      },
    };
  } else {
    return { level: env.PINO_LOG_LEVEL, name: "api", base: { service: "Fastify" } };
  }
}

export const logger = envToLogger();
