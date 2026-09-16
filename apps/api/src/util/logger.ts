import { APP_NAME } from "@diamomd/shared";
import env from "@/config/env.js";

function envToLogger() {
  if (env.APP_ENV === "development" || env.APP_ENV === "staging") {
    return {
      name: `${APP_NAME}-api`,
      level: env.PINO_LOG_LEVEL,
      transport: {
        target: "pino-pretty",
        options: {
          translateTime: "HH:MM:ss Z",
          ignore: "pid,hostname",
        },
      },
    };
  } else {
    return { name: `${APP_NAME}-api` };
  }
}

const logger = envToLogger();

export default logger;
