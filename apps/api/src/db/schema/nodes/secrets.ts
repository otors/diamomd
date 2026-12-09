import { SECRET_LEVELS } from "@diamomd/shared/vaults";
import { pgEnum, primaryKey, snakeCase } from "drizzle-orm/pg-core";
import { timeMetadata } from "../columns.helpers.js";
import { nodeAccessSettings } from "./access-settings.js";

export const nodeSecretLevel = pgEnum("node_secret_level", SECRET_LEVELS);

export const nodeSecrets = snakeCase.table(
  "node_secrets",
  (t) => ({
    nodeId: t
      .uuid()
      .notNull()
      .references(() => nodeAccessSettings.nodeId, { onDelete: "cascade" }),
    level: nodeSecretLevel().notNull(),
    hash: t.text().notNull(),
    /** New on every set, so grants made with an earlier secret stop matching. */
    secretId: t.uuid().notNull().defaultRandom(),
    ...timeMetadata,
  }),
  (t) => [primaryKey({ columns: [t.nodeId, t.level] })],
);
