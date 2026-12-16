CREATE TABLE `frequency_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_type_id` text NOT NULL,
	`unit_id` text DEFAULT '' NOT NULL,
	`every_days` integer NOT NULL,
	`version` integer NOT NULL,
	`effective_from` text NOT NULL,
	`is_example` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`asset_type_id`) REFERENCES `asset_types`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `frequency_rules_uq` ON `frequency_rules` (`asset_type_id`,`unit_id`,`version`);--> statement-breakpoint
CREATE TABLE `holidays` (
	`date` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`active_ingredient` text NOT NULL,
	`concentration` text,
	`contact_time_min` integer,
	`sanitary_registration` text,
	`is_example` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE TABLE `protocol_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`protocol_id` text NOT NULL,
	`version` integer NOT NULL,
	`steps_json` text NOT NULL,
	`published_at` text,
	`is_example` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`protocol_id`) REFERENCES `protocols`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pv_protocol_version_uq` ON `protocol_versions` (`protocol_id`,`version`);--> statement-breakpoint
CREATE TABLE `protocols` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE TABLE `requests` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_id` text NOT NULL,
	`requested_by` text NOT NULL,
	`kind` text NOT NULL,
	`urgent` integer DEFAULT false NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`work_order_id` text,
	`decided_by` text,
	`decided_at` text,
	`decision_note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `requests_status_created_idx` ON `requests` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `saved_filters` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`view` text NOT NULL,
	`name` text NOT NULL,
	`query_json` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `saved_filters_user_view_idx` ON `saved_filters` (`user_id`,`view`);--> statement-breakpoint
CREATE TABLE `schedule_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`plan_id` text,
	`site_id` text NOT NULL,
	`status` text DEFAULT 'staging' NOT NULL,
	`expected_chunks` integer DEFAULT 1 NOT NULL,
	`received_chunks` integer DEFAULT 0 NOT NULL,
	`work_order_count` integer DEFAULT 0 NOT NULL,
	`summary_json` text,
	`activated_at` text,
	`undone_at` text,
	`undone_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`plan_id`) REFERENCES `schedule_plans`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`undone_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `schedule_batches_site_created_idx` ON `schedule_batches` (`site_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `schedule_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`site_id` text NOT NULL,
	`selection_json` text NOT NULL,
	`rrule` text NOT NULL,
	`window_start` text,
	`window_end` text,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`distribute_by_crew` integer DEFAULT true NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `schedule_plans_site_idx` ON `schedule_plans` (`site_id`);--> statement-breakpoint
ALTER TABLE `asset_types` ADD `active` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `assets` ADD `room_id` text REFERENCES assets(id);--> statement-breakpoint
ALTER TABLE `assets` ADD `room_kind` text;--> statement-breakpoint
ALTER TABLE `assets` ADD `bed_count` integer;--> statement-breakpoint
ALTER TABLE `assets` ADD `active` integer DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX `assets_room_idx` ON `assets` (`room_id`);--> statement-breakpoint
ALTER TABLE `checkpoint_templates` ADD `active` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `floors` ADD `building` text;--> statement-breakpoint
ALTER TABLE `floors` ADD `active` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `swab_lots` ADD `active` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `window_start` text DEFAULT '07:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `window_end` text DEFAULT '19:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `skip_sundays` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `skip_holidays` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `crews` ADD `shift_start` text DEFAULT '07:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `crews` ADD `shift_end` text DEFAULT '19:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `crews` ADD `work_days` text DEFAULT '1,2,3,4,5,6' NOT NULL;--> statement-breakpoint
ALTER TABLE `crews` ADD `active` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `work_orders` ADD `notes` text;--> statement-breakpoint
ALTER TABLE `work_orders` ADD `cancel_reason` text;--> statement-breakpoint
ALTER TABLE `work_orders` ADD `request_id` text;--> statement-breakpoint
ALTER TABLE `work_orders` ADD `staged` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `work_orders_crew_date_idx` ON `work_orders` (`crew_id`,`scheduled_date`);--> statement-breakpoint
CREATE INDEX `work_orders_batch_idx` ON `work_orders` (`batch_id`);