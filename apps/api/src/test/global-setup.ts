import pg from "pg";
import { runMigrations } from "../db/migrations.js";
import { TEST_DATABASE_URL } from "./database-url.js";

async function ensureDatabaseExists(databaseUrl: string) {
  const url = new URL(databaseUrl);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!/^[a-z_][a-z0-9_]*$/.test(database)) throw new Error(`Unexpected test database name: "${database}"`);

  url.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
    if (!rowCount) await admin.query(`CREATE DATABASE "${database}"`);
  } finally {
    await admin.end();
  }
}

export default async function setup() {
  await ensureDatabaseExists(TEST_DATABASE_URL);
  await runMigrations(TEST_DATABASE_URL);
}
