import env from "@/config/env.js";
import relations from "@/db/relations.js";
import { logger as baseLogger } from "@/util/logger.js";
import { DefaultLogger } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

class FastifyDrizzleLogger extends DefaultLogger {
  constructor() {
    const childLogger = baseLogger.child({ service: "DrizzleORM" });
    super({ writer: { write: (message: string) => childLogger.debug(message) } });
  }
}

const pool = new Pool({ connectionString: env.DATABASE_URL });

export const db = drizzle({ client: pool, relations, logger: new FastifyDrizzleLogger() });
export type DrizzleDatabase = typeof db;

export default db;
