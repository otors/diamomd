import "dotenv/config";
import { z } from "zod";
import type { OAuthProvider } from "../util/auth/providers.js";
import { OAUTH_PROVIDERS } from "./constants.js";

type OAuthProviderEnvKey = `${Uppercase<OAuthProvider>}_CLIENT_${"ID" | "SECRET"}`;

const oauthShape = Object.fromEntries(
  OAUTH_PROVIDERS.flatMap((p) => {
    const prefix = p.toUpperCase();
    return [
      [`${prefix}_CLIENT_ID`, z.string().optional()],
      [`${prefix}_CLIENT_SECRET`, z.string().optional()],
    ];
  }),
) as Record<OAuthProviderEnvKey, z.ZodOptional<z.ZodString>>;

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1024).max(65535).default(3333),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  APP_ENV: z.enum(["development", "staging", "production"]).default("development"),
  TRUST_PROXY: z
    .union([z.literal("false"), z.literal("true"), z.coerce.number().int().min(0)])
    .default("false")
    .transform((value) => {
      if (value === "false" || value === 0) return false;
      if (value === "true") return true;
      return value;
    }),
  PINO_LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),

  // Auth configuration
  BETTER_AUTH_SECRET: z.string().min(32, "Auth secret must be at least 32 characters"),
  BETTER_AUTH_URL: z.url(),
  TRUSTED_ORIGINS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url())),

  // OAuth Providers
  ...oauthShape,
  OAUTH_PROVIDERS_DISABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid envirnment variables:\n" + z.prettifyError(parsed.error));
  process.exit(1);
}

export type EnvConfig = z.infer<typeof envSchema>;
export const env = parsed.data satisfies EnvConfig;

export default env;
