CREATE TABLE `managed_media` (
	`object_key` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`history_id` text NOT NULL,
	`content_type` text NOT NULL,
	`bytes` integer NOT NULL,
	`status` text NOT NULL,
	`protected` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `managed_media_record` ON `managed_media` (`owner_id`,`history_id`);--> statement-breakpoint
CREATE INDEX `managed_media_cleanup` ON `managed_media` (`status`,`protected`,`expires_at`);--> statement-breakpoint
CREATE TABLE `storage_operations` (
	`month` text NOT NULL,
	`kind` text NOT NULL,
	`used` integer NOT NULL,
	PRIMARY KEY(`month`, `kind`)
);
