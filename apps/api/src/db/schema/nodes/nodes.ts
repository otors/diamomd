import { ne } from "drizzle-orm";
import { check, index, snakeCase, unique, type AnyPgColumn } from "drizzle-orm/pg-core";
import { users } from "../auth/users.js";

export const nodes = snakeCase.table(
  "nodes",
  (t) => ({
    id: t.uuid().primaryKey().defaultRandom(),
    name: t.varchar().notNull(),
    displayName: t.varchar().notNull(),
    parentId: t.uuid().references((): AnyPgColumn => nodes.id, { onDelete: "cascade" }),
    ownerId: t.uuid().references(() => users.id, { onDelete: "cascade" }),
  }),
  (t) => [
    unique().on(t.ownerId, t.parentId, t.name).nullsNotDistinct(),
    index().on(t.parentId),
    check("nodes_not_own_parent", ne(t.parentId, t.id)),
  ],
);
