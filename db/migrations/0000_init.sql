CREATE TABLE `asset_types` (
	`id` text PRIMARY KEY NOT NULL,
	`class` text NOT NULL,
	`name` text NOT NULL,
	`checkpoint_template_id` text,
	`protocol_id` text,
	`standard_minutes` integer NOT NULL,
	`suggested_frequency_days` integer,
	`requires_biomed_check` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`checkpoint_template_id`) REFERENCES `checkpoint_templates`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`class` text NOT NULL,
	`asset_type_id` text NOT NULL,
	`unit_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`qr_token` text NOT NULL,
	`serial` text,
	`fixed_asset_number` text,
	`brand` text,
	`model` text,
	`criticality` text,
	`biomed_owner_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`isolation_flag` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`asset_type_id`) REFERENCES `asset_types`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assets_code_uq` ON `assets` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `assets_qr_uq` ON `assets` (`qr_token`);--> statement-breakpoint
CREATE INDEX `assets_unit_idx` ON `assets` (`unit_id`);--> statement-breakpoint
CREATE TABLE `checkpoint_template_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`template_id` text NOT NULL,
	`version` integer NOT NULL,
	`published_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`template_id`) REFERENCES `checkpoint_templates`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ctv_template_version_uq` ON `checkpoint_template_versions` (`template_id`,`version`);--> statement-breakpoint
CREATE TABLE `checkpoint_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE TABLE `checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`template_version_id` text NOT NULL,
	`name` text NOT NULL,
	`surface_category` text NOT NULL,
	`reference_photo_key` text,
	`sort_order` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`template_version_id`) REFERENCES `checkpoint_template_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `checkpoints_version_idx` ON `checkpoints` (`template_version_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `floors` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`name` text NOT NULL,
	`level` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `floors_site_idx` ON `floors` (`site_id`);--> statement-breakpoint
CREATE TABLE `luminometers` (
	`id` text PRIMARY KEY NOT NULL,
	`brand` text NOT NULL,
	`model` text NOT NULL,
	`serial` text NOT NULL,
	`last_verified_at` text,
	`verification_due_at` text,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE TABLE `sites` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE TABLE `swab_lots` (
	`id` text PRIMARY KEY NOT NULL,
	`brand` text NOT NULL,
	`lot` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE TABLE `threshold_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`luminometer_model` text NOT NULL,
	`surface_category` text NOT NULL,
	`pass_max` integer NOT NULL,
	`caution_max` integer,
	`version` integer NOT NULL,
	`effective_from` text NOT NULL,
	`is_example` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `threshold_model_cat_version_uq` ON `threshold_sets` (`luminometer_model`,`surface_category`,`version`);--> statement-breakpoint
CREATE TABLE `units` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`name` text NOT NULL,
	`risk_level` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `units_floor_idx` ON `units` (`floor_id`);--> statement-breakpoint
CREATE TABLE `crew_members` (
	`crew_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`crew_id`, `user_id`),
	FOREIGN KEY (`crew_id`) REFERENCES `crews`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `crews` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`site_id` text NOT NULL,
	`shift` text NOT NULL,
	`capacity_minutes` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `roles` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `roles_key_unique` ON `roles` (`key`);--> statement-breakpoint
CREATE TABLE `user_roles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`role_id` text NOT NULL,
	`scope_site_id` text,
	`scope_unit_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`scope_site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`scope_unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `user_roles_user_idx` ON `user_roles` (`user_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`email` text,
	`full_name` text NOT NULL,
	`document_type` text,
	`document_number` text,
	`job_title` text,
	`pin_hash` text,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_uq` ON `users` (`username`);--> statement-breakpoint
CREATE TABLE `atp_readings` (
	`id` text PRIMARY KEY NOT NULL,
	`work_order_id` text NOT NULL,
	`attempt` integer NOT NULL,
	`checkpoint_id` text NOT NULL,
	`rlu` integer NOT NULL,
	`band` text NOT NULL,
	`threshold_set_id` text NOT NULL,
	`luminometer_id` text NOT NULL,
	`swab_lot_id` text NOT NULL,
	`measured_by` text NOT NULL,
	`measured_at` text NOT NULL,
	`captured_at` text NOT NULL,
	`received_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`checkpoint_id`) REFERENCES `checkpoints`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`threshold_set_id`) REFERENCES `threshold_sets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`luminometer_id`) REFERENCES `luminometers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`swab_lot_id`) REFERENCES `swab_lots`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`measured_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `atp_readings_checkpoint_measured_idx` ON `atp_readings` (`checkpoint_id`,`measured_at`);--> statement-breakpoint
CREATE INDEX `atp_readings_wo_attempt_idx` ON `atp_readings` (`work_order_id`,`attempt`);--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text NOT NULL,
	`diff_json` text,
	`ip` text,
	`user_agent` text,
	`request_id` text,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_log_entity_idx` ON `audit_log` (`entity`,`entity_id`);--> statement-breakpoint
CREATE TABLE `executions` (
	`id` text PRIMARY KEY NOT NULL,
	`work_order_id` text NOT NULL,
	`attempt` integer NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`executed_by` text NOT NULL,
	`checklist_json` text,
	`notes` text,
	`captured_at` text NOT NULL,
	`received_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`executed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `executions_wo_idx` ON `executions` (`work_order_id`,`attempt`);--> statement-breakpoint
CREATE TABLE `kpi_daily` (
	`date` text NOT NULL,
	`unit_id` text NOT NULL,
	`asset_type_id` text NOT NULL,
	`crew_id` text DEFAULT '' NOT NULL,
	`metric_key` text NOT NULL,
	`numerator` integer NOT NULL,
	`denominator` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `kpi_daily_uq` ON `kpi_daily` (`date`,`unit_id`,`asset_type_id`,`crew_id`,`metric_key`);--> statement-breakpoint
CREATE INDEX `kpi_daily_metric_date_idx` ON `kpi_daily` (`metric_key`,`date`);--> statement-breakpoint
CREATE TABLE `kpi_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`kpi_key` text NOT NULL,
	`unit_id` text,
	`target_x1000` integer NOT NULL,
	`valid_from` text NOT NULL,
	`is_example` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text NOT NULL,
	`value_json` text NOT NULL,
	`version` integer NOT NULL,
	`changed_by` text,
	`changed_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `settings_key_version_uq` ON `settings` (`key`,`version`);--> statement-breakpoint
CREATE TABLE `work_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`asset_id` text NOT NULL,
	`kind` text NOT NULL,
	`priority` integer DEFAULT 3 NOT NULL,
	`scheduled_date` text NOT NULL,
	`window_start` text NOT NULL,
	`window_end` text NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`crew_id` text,
	`assignee_id` text,
	`plan_id` text,
	`batch_id` text,
	`attempt` integer DEFAULT 1 NOT NULL,
	`rework_count` integer DEFAULT 0 NOT NULL,
	`versions_snapshot_json` text NOT NULL,
	`closed_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`crew_id`) REFERENCES `crews`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `work_orders_code_uq` ON `work_orders` (`code`);--> statement-breakpoint
CREATE INDEX `work_orders_status_date_idx` ON `work_orders` (`status`,`scheduled_date`);--> statement-breakpoint
CREATE INDEX `work_orders_asset_date_idx` ON `work_orders` (`asset_id`,`scheduled_date`);--> statement-breakpoint
CREATE INDEX `work_orders_assignee_date_idx` ON `work_orders` (`assignee_id`,`scheduled_date`);