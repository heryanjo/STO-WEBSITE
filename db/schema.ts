import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const promptTemplates = sqliteTable("prompt_templates", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  title: text("title").notNull(),
  prompt: text("prompt").notNull(),
  revision: integer("revision").notNull().default(1),
  updatedAt: integer("updated_at").notNull(),
}, table => [index("prompt_templates_owner_updated").on(table.ownerId, table.updatedAt)]);
