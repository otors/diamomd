import { index, snakeCase } from "drizzle-orm/pg-core";
import { timeMetadataNoDefaultUpdate } from "../columns.helpers.js";
import { users } from "./users.js";

export const accounts = snakeCase.table(
  "accounts",
  (t) => ({
    id: t.text("id").primaryKey(),
    accountId: t.text("account_id").notNull(),
    providerId: t.text("provider_id").notNull(),
    userId: t
      .text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: t.text("access_token"),
    refreshToken: t.text("refresh_token"),
    idToken: t.text("id_token"),
    accessTokenExpiresAt: t.timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: t.timestamp("refresh_token_expires_at"),
    scope: t.text("scope"),
    password: t.text("password"),
    ...timeMetadataNoDefaultUpdate,
  }),
  (table) => [index("accounts_userId_idx").on(table.userId)],
);
