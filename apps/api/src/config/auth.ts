import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "../db/client.js";
import schema from "../db/schema.js";
import { password as pw } from "../util/password.js";
import { env } from "./env.js";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    usePlural: true,
    schema,
  }),
  secret: env.BETTER_AUTH_SECRET,
  basePath: "/auth",
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    password: {
      hash: (password: string) => pw.hash(password),
      verify: ({ password, hash }) => pw.verify(password, hash),
    },
  },
} satisfies BetterAuthOptions);

export default auth;
