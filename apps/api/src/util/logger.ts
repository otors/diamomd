import type { FastifyBaseLogger } from "fastify";
import pino, { type LoggerOptions } from "pino";
import env from "../config/env.js";

const REDACT_OPTIONS = {
  paths: ["req.headers.cookie", "req.headers.authorization", "res.headers['set-cookie']"],
  censor: "[REDACTED]",
};

function envToLogger(): LoggerOptions {
  if (env.APP_ENV === "development" || env.APP_ENV === "staging") {
    return {
      level: env.PINO_LOG_LEVEL,
      name: "api",
      base: { service: "Fastify" },
      redact: REDACT_OPTIONS,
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
    return { level: env.PINO_LOG_LEVEL, name: "api", base: { service: "Fastify" }, redact: REDACT_OPTIONS };
  }
}

export const logger = pino(envToLogger()) as FastifyBaseLogger;
