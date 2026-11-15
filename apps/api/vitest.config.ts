import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./src/test/database-url.js";

export default defineConfig({
  test: {
    env: {
      NODE_ENV: "test",
      DATABASE_URL: TEST_DATABASE_URL,
      BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters-long",
      BETTER_AUTH_URL: "http://localhost:3333",
      PINO_LOG_LEVEL: "silent",
      OAUTH_PROVIDERS_DISABLED: "true",
    },
    globalSetup: ["./src/test/global-setup.ts"],
    // API tests share one database and truncate it between tests.
    fileParallelism: false,
  },
});
