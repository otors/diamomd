import { ALLOWLIST_LEVELS } from "@diamomd/shared/vaults";
import { pgEnum, primaryKey, snakeCase } from "drizzle-orm/pg-core";
import { users } from "../auth/users.js";
import { timeMetadata } from "../columns.helpers.js";
import { nodeAccessSettings } from "./access-settings.js";

export const nodeAllowlistLevel = pgEnum("node_allowlist_level", ALLOWLIST_LEVELS);

export const nodeAllowlistEntries = snakeCase.table(
  "node_allowlist_entries",
  (t) => ({
    nodeId: t
      .uuid()
      .notNull()
      .references(() => nodeAccessSettings.nodeId, { onDelete: "cascade" }),
    userId: t
      .uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    level: nodeAllowlistLevel().notNull(),
    ...timeMetadata,
  }),
  (t) => [primaryKey({ columns: [t.nodeId, t.userId, t.level] })],
);
