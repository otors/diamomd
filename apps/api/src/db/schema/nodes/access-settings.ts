import { ACCESS_MODES } from "@diamomd/shared/vaults";
import { pgEnum, snakeCase } from "drizzle-orm/pg-core";
import { timeMetadata } from "../columns.helpers.js";
import { nodes } from "./nodes.js";

export const nodeAccessMode = pgEnum("node_access_mode", ACCESS_MODES);

export const nodeAccessSettings = snakeCase.table("node_access_settings", (t) => ({
  nodeId: t
    .uuid()
    .primaryKey()
    .references(() => nodes.id, { onDelete: "cascade" }),
  mode: nodeAccessMode().notNull(),
  ...timeMetadata,
}));
