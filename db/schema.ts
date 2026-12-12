import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const promptTemplates = sqliteTable("prompt_templates", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  title: text("title").notNull(),
  prompt: text("prompt").notNull(),
  revision: integer("revision").notNull().default(1),
  updatedAt: integer("updated_at").notNull(),
}, table => [index("prompt_templates_owner_updated").on(table.ownerId, table.updatedAt)]);

export const studioUsers = sqliteTable("studio_users", {
  email: text("email").primaryKey(),
  userId: text("user_id"),
  enabled: integer("enabled").notNull().default(1),
  createdAt: integer("created_at").notNull(),
  lastSeenAt: integer("last_seen_at"),
});

export const studioGenerations = sqliteTable("studio_generations", {
  id: text("id").primaryKey(),
  requestId: text("request_id"),
  ownerId: text("owner_id").notNull(),
  email: text("email").notNull(),
  modelId: text("model_id").notNull(),
  kind: text("kind").notNull(),
  status: text("status").notNull(),
  imageCount: integer("image_count").notNull().default(0),
  videoCount: integer("video_count").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  completedAt: integer("completed_at"),
}, table => [
  uniqueIndex("studio_generations_request").on(table.requestId),
  index("studio_generations_created").on(table.createdAt),
  index("studio_generations_owner_created").on(table.ownerId, table.createdAt),
]);

export const studioUploads = sqliteTable("studio_uploads", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  contentType: text("content_type").notNull(),
  createdAt: integer("created_at").notNull(),
}, table => [index("studio_uploads_created").on(table.createdAt)]);
