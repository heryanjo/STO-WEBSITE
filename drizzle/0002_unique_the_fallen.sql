CREATE TABLE `cloud_history` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`request_id` text,
	`status` text NOT NULL,
	`record` text,
	`favorite` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	PRIMARY KEY(`owner_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `cloud_history_page` ON `cloud_history` (`owner_id`,`deleted_at`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `cloud_history_request` ON `cloud_history` (`owner_id`,`request_id`,`status`);