import { snakeCase } from "drizzle-orm/pg-core";
import { nodes } from "./nodes.js";

export const nodeContent = snakeCase.table("node_content", (t) => ({
  nodeId: t
    .uuid()
    .primaryKey()
    .references(() => nodes.id, { onDelete: "cascade" }),
  /** Written by the server from the Yjs document; Sprint 1 notes only have this until they are first opened. */
  plainText: t.text().notNull().default(""),
  /** Null until the note is first opened for sync, which seeds it from `plainText`. */
  yjsState: t.bytea(),
  isEmpty: t.boolean().notNull().default(true),
  lastActivityAt: t.timestamp({ withTimezone: true }),
}));
