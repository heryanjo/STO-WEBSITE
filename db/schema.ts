import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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

export const cloudHistory = sqliteTable("cloud_history", {
  ownerId: text("owner_id").notNull(),
  id: text("id").notNull(),
  requestId: text("request_id"),
  status: text("status").notNull(),
  record: text("record"),
  favorite: integer("favorite").notNull().default(0),
  archived: integer("archived").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  deletedAt: integer("deleted_at"),
}, table => [
  primaryKey({ columns: [table.ownerId, table.id] }),
  index("cloud_history_page").on(table.ownerId, table.deletedAt, table.createdAt, table.id),
  index("cloud_history_request").on(table.ownerId, table.requestId, table.status),
]);

export const studioConfiguration = sqliteTable("studio_configuration", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const studioAudit = sqliteTable("studio_audit", {
  id: text("id").primaryKey(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  createdAt: integer("created_at").notNull(),
}, table => [index("studio_audit_created").on(table.createdAt)]);

export const managedMedia = sqliteTable("managed_media", {
  objectKey: text("object_key").primaryKey(),
  ownerId: text("owner_id").notNull(),
  historyId: text("history_id").notNull(),
  contentType: text("content_type").notNull(),
  bytes: integer("bytes").notNull(),
  status: text("status").notNull(),
  protected: integer("protected").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at"),
}, table => [uniqueIndex("managed_media_record").on(table.ownerId, table.historyId), index("managed_media_cleanup").on(table.status, table.protected, table.expiresAt)]);

export const storageOperations = sqliteTable("storage_operations", {
  month: text("month").notNull(),
  kind: text("kind").notNull(),
  used: integer("used").notNull(),
}, table => [primaryKey({ columns: [table.month, table.kind] })]);
