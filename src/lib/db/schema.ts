import { boolean, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  provider: text("provider").notNull(),
  subject: text("subject").notNull(),
  enabled: boolean("enabled").default(true).notNull(),
}, table => [unique("users_identity").on(table.provider, table.subject)]);
