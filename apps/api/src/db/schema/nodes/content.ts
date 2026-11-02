import { snakeCase } from "drizzle-orm/pg-core";
import { nodes } from "./nodes.js";

export const nodeContent = snakeCase.table("node_content", (t) => ({
  nodeId: t
    .uuid()
    .primaryKey()
    .references(() => nodes.id, { onDelete: "cascade" }),
  plainText: t.text().notNull().default(""),
}));
