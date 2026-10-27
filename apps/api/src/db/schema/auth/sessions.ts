import { index, snakeCase } from "drizzle-orm/pg-core";
import { timeMetadataNoDefaultUpdate } from "../columns.helpers.js";
import { users } from "./users.js";

export const sessions = snakeCase.table(
  "sessions",
  (t) => ({
    id: t.uuid("id").defaultRandom().primaryKey(),
    expiresAt: t.timestamp("expires_at").notNull(),
    token: t.text("token").notNull().unique(),
    ...timeMetadataNoDefaultUpdate,
    ipAddress: t.text("ip_address"),
    userAgent: t.text("user_agent"),
    userId: t
      .uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  }),
  (table) => [index("sessions_userId_idx").on(table.userId)],
);
