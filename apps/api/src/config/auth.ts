import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { openAPI, username } from "better-auth/plugins";
import { db } from "../db/client.js";
import schema from "../db/schema.js";
import { providers } from "../util/auth/providers.js";
import { logger } from "../util/logger.js";
import { password as pw } from "../util/password.js";
import { AUTH_BASE_PATH } from "./constants.js";
import { env } from "./env.js";

const USERNAME_REGEX = /^(?!-)(?!.*--)(?!.*-$)[a-z0-9-]{1,40}$/i;

export const auth = betterAuth({
  plugins: [
    openAPI(),
    username({
      minUsernameLength: 1,
      maxUsernameLength: 40,
      usernameValidator: (u) => USERNAME_REGEX.test(u),
      immutableUsername: true,
    }),
  ],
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
  advanced: {
    database: {
      generateId: "uuid",
    },
  },
} satisfies BetterAuthOptions);

export default auth;
