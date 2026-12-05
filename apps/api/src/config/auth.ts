import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  normalizeUsername,
  passwordSchema,
  usernameSchema,
} from "@diamomd/shared/auth";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { openAPI, username } from "better-auth/plugins";
import { db } from "../db/client.js";
import schema from "../db/schema.js";
import { providers } from "../util/auth/providers.js";
import { socialProvidersPlugin } from "../util/auth/social-providers-plugin.js";
import { logger } from "../util/logger.js";
import { password as pw } from "../util/password.js";
import { AUTH_BASE_PATH } from "./constants.js";
import { env } from "./env.js";

const PASSWORD_FIELD_BY_PATH: Record<string, string> = {
  "/sign-up/email": "password",
  "/change-password": "newPassword",
  "/reset-password": "newPassword",
};

function assertStrongPassword(password: unknown) {
  if (typeof password !== "string") return;
  const result = passwordSchema.safeParse(password);
  if (!result.success) {
    throw APIError.from("BAD_REQUEST", {
      code: "PASSWORD_TOO_WEAK",
      message: result.error.issues[0]?.message ?? "Password too weak",
    });
  }
}

function assertDisplayUsername(path: string, body: Record<string, unknown>) {
  const { username, displayUsername } = body;
  if (displayUsername === undefined) return;
  if (path === "/update-user") {
    throw APIError.from("BAD_REQUEST", {
      code: "DISPLAY_USERNAME_IS_IMMUTABLE",
      message: "Display username cannot be changed",
    });
  }
  if (
    path === "/sign-up/email" &&
    (typeof displayUsername !== "string" ||
      typeof username !== "string" ||
      normalizeUsername(displayUsername) !== normalizeUsername(username))
  ) {
    throw APIError.from("BAD_REQUEST", {
      code: "INVALID_DISPLAY_USERNAME",
      message: "Display username must match the username",
    });
  }
}

const enforceAccountRules = createAuthMiddleware(async (ctx) => {
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  const passwordField = PASSWORD_FIELD_BY_PATH[ctx.path];
  if (passwordField) assertStrongPassword(body[passwordField]);
  assertDisplayUsername(ctx.path, body);
});

export const auth = betterAuth({
  plugins: [
    openAPI(),
    username({
      minUsernameLength: USERNAME_MIN_LENGTH,
      maxUsernameLength: USERNAME_MAX_LENGTH,
      usernameValidator: (u) => usernameSchema.safeParse(u).success,
      usernameNormalization: normalizeUsername,
      immutableUsername: true,
    }),
    socialProvidersPlugin(),
  ],
  hooks: { before: enforceAccountRules },
  trustedOrigins: env.TRUSTED_ORIGINS,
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
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: PASSWORD_MAX_LENGTH,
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
