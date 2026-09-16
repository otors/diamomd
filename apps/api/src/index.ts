import Fastify from "fastify";
import { APP_NAME } from "@diamomd/shared";
import env from "./config/env.js";

const envToLogger = {
  development: {
    transport: {
      target: "pino-pretty",
      options: {
        translateTime: "HH:MM:ss Z",
        ignore: "pid,hostname",
      },
    },
  },
  production: true,
  test: false,
} as const;

const fastify = Fastify({
  logger: envToLogger[env.NODE_ENV],
});

fastify.get("/", async () => {
  return { app: APP_NAME, status: "ok" };
});

fastify.get("/health", async () => {
  return { status: "ok" };
});

const start = async () => {
  try {
    const port = Number(env.PORT ?? 3000);
    await fastify.listen({ port, host: "0.0.0.0" });
  } catch (error) {
    fastify.log.error(error);
    process.exit(1);
  }
};

start();
