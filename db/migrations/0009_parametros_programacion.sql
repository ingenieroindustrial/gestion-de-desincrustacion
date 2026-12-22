CREATE TABLE `schedule_rules` (
	`asset_id` text PRIMARY KEY NOT NULL,
	`included` integer DEFAULT true NOT NULL,
	`every_months` integer DEFAULT 1 NOT NULL,
	`preferred_week` integer,
	`preferred_weekday` integer,
	`own_minutes` integer,
	`group_name` text,
	`updated_at` text NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
