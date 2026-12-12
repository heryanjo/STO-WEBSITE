CREATE TABLE `studio_generations` (
	`id` text PRIMARY KEY NOT NULL,
	`request_id` text,
	`owner_id` text NOT NULL,
	`email` text NOT NULL,
	`model_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`image_count` integer DEFAULT 0 NOT NULL,
	`video_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`completed_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `studio_generations_request` ON `studio_generations` (`request_id`);--> statement-breakpoint
CREATE INDEX `studio_generations_created` ON `studio_generations` (`created_at`);--> statement-breakpoint
CREATE INDEX `studio_generations_owner_created` ON `studio_generations` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `studio_uploads` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`content_type` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `studio_uploads_created` ON `studio_uploads` (`created_at`);--> statement-breakpoint
CREATE TABLE `studio_users` (
	`email` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`enabled` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer
);
