import { snakeCase } from "drizzle-orm/pg-core";
import { timeMetadata } from "../columns.helpers.js";

export const users = snakeCase.table("users", (t) => ({
  id: t.uuid("id").defaultRandom().primaryKey(),
  name: t.text("name").notNull(),
  email: t.text("email").notNull().unique(),
  emailVerified: t.boolean("email_verified").default(false).notNull(),
  image: t.text("image"),
  ...timeMetadata,
  username: t.text("username").unique(),
  displayUsername: t.text("display_username"),
}));
