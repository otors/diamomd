import { index, snakeCase } from "drizzle-orm/pg-core";
import { timeMetadata } from "../columns.helpers.js";

export const verifications = snakeCase.table(
  "verifications",
  (t) => ({
    id: t.uuid("id").defaultRandom().primaryKey(),
    identifier: t.text("identifier").notNull(),
    value: t.text("value").notNull(),
    expiresAt: t.timestamp("expires_at").notNull(),
    ...timeMetadata,
  }),
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);
