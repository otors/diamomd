import env from "./config/env.js";
import { runMigrations } from "./db/migrations.js";
import { logger } from "./util/logger.js";

try {
  await runMigrations(env.DATABASE_URL);
  logger.info("Migrations applied");
} catch (err) {
  logger.error(err, "Migrations failed");
  // exitCode instead of exit(), so the async log transport can flush before Node stops.
  process.exitCode = 1;
}
