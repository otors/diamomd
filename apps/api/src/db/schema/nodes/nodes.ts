import { NODE_EXTENSIONS } from "@diamomd/shared/names";
import { ne, sql } from "drizzle-orm";
import { check, index, pgEnum, snakeCase, unique, type AnyPgColumn } from "drizzle-orm/pg-core";
import { users } from "../auth/users.js";
import { timeMetadata } from "../columns.helpers.js";

export const nodeExtension = pgEnum("node_extension", NODE_EXTENSIONS);

export const nodes = snakeCase.table(
  "nodes",
  (t) => ({
    id: t.uuid().primaryKey().defaultRandom(),
    name: t.varchar().notNull(),
    displayName: t.varchar().notNull(),
    extension: nodeExtension().notNull().default("md"),
    isFolder: t.boolean().notNull().default(false),
    parentId: t.uuid().references((): AnyPgColumn => nodes.id, { onDelete: "no action" }),
    ownerId: t.uuid().references(() => users.id, { onDelete: "cascade" }),
    ...timeMetadata,
  }),
  (t) => [
    unique().on(t.ownerId, t.parentId, t.name).nullsNotDistinct(),
    index().on(t.parentId),
    check("nodes_not_own_parent", ne(t.parentId, t.id)),
    check("nodes_name_not_empty", ne(t.name, "")),
    check("nodes_display_name_not_empty", ne(t.displayName, "")),
    check("nodes_name_nfc", sql`${t.name} IS NFC NORMALIZED`),
    check("nodes_display_name_nfc", sql`${t.displayName} IS NFC NORMALIZED`),
    check("nodes_name_matches_extension", sql`${t.extension} = 'md' OR ${t.name} LIKE ('%.' || ${t.extension}::text)`),
  ],
);
