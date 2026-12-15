CREATE TABLE `studio_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `studio_audit_created` ON `studio_audit` (`created_at`);--> statement-breakpoint
CREATE TABLE `studio_configuration` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
