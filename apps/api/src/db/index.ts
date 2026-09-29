import env from "@/config/env.js";
import { DefaultLogger } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { FastifyBaseLogger } from "fastify";
import { Pool } from "pg";
import relations from "./relations.js";

export function createDb(baseLogger?: FastifyBaseLogger) {
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  const logger = new FastifyDrizzleLogger(baseLogger);
  return drizzle({ client: pool, relations, logger });
}

export type Database = ReturnType<typeof createDb>;

class FastifyDrizzleLogger extends DefaultLogger {
  constructor(baseLogger?: FastifyBaseLogger) {
    if (!baseLogger) {
      super();
      return;
    }
    const childLogger = baseLogger.child({ service: "DrizzleORM" });
    super({ writer: { write: (message: string) => childLogger.debug(message) } });
  }
}
