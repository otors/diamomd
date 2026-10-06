import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { openAPI } from "better-auth/plugins";
import { db } from "../db/client.js";
import schema from "../db/schema.js";
import { providers } from "../util/auth/providers.js";
import { logger } from "../util/logger.js";
import { password as pw } from "../util/password.js";
import { AUTH_BASE_PATH } from "./constants.js";
import { env } from "./env.js";

export const auth = betterAuth({
  plugins: [openAPI()],
  database: drizzleAdapter(db, {
    provider: "pg",
    usePlural: true,
    schema,
  }),
  secret: env.BETTER_AUTH_SECRET,
  basePath: AUTH_BASE_PATH,
  logger: {
    disabled: false,
    disableColors: false,
    level: "debug",
    log: (level, message, ...args) => {
      logger.child({ service: "BetterAuth" })[level](`${message}`, ...args);
    },
  },
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    password: {
      hash: (password: string) => pw.hash(password),
      verify: ({ password, hash }) => pw.verify(password, hash),
    },
  },
  socialProviders: providers,
} satisfies BetterAuthOptions);

export default auth;
