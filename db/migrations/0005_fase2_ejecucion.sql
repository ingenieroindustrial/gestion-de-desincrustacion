CREATE TABLE `equipment_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`work_order_id` text NOT NULL,
	`asset_id` text NOT NULL,
	`stage` text NOT NULL,
	`physical_state` text NOT NULL,
	`functional_state` text NOT NULL,
	`maintenance_report` text,
	`notes` text,
	`unfit` integer DEFAULT false NOT NULL,
	`checked_by` text NOT NULL,
	`captured_at` text NOT NULL,
	`received_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`checked_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `equipment_checks_wo_idx` ON `equipment_checks` (`work_order_id`);--> statement-breakpoint
CREATE INDEX `equipment_checks_asset_idx` ON `equipment_checks` (`asset_id`,`captured_at`);--> statement-breakpoint
CREATE TABLE `evidence_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`work_order_id` text NOT NULL,
	`attempt` integer NOT NULL,
	`kind` text NOT NULL,
	`r2_key` text NOT NULL,
	`sha256` text NOT NULL,
	`content_type` text NOT NULL,
	`bytes` integer NOT NULL,
	`uploaded_by` text NOT NULL,
	`captured_at` text NOT NULL,
	`received_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `evidence_photos_wo_idx` ON `evidence_photos` (`work_order_id`);--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`route` text NOT NULL,
	`status` integer NOT NULL,
	`response_json` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idempotency_user_key_uq` ON `idempotency_keys` (`user_id`,`key`);--> statement-breakpoint
CREATE INDEX `idempotency_created_idx` ON `idempotency_keys` (`created_at`);--> statement-breakpoint
CREATE TABLE `issues` (
	`id` text PRIMARY KEY NOT NULL,
	`work_order_id` text NOT NULL,
	`reason_code` text NOT NULL,
	`reason_label` text NOT NULL,
	`detail` text,
	`suggested_date` text NOT NULL,
	`reported_by` text NOT NULL,
	`late_justification` text,
	`captured_at` text NOT NULL,
	`received_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reported_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `issues_wo_idx` ON `issues` (`work_order_id`);--> statement-breakpoint
CREATE TABLE `nonconformity_acceptances` (
	`id` text PRIMARY KEY NOT NULL,
	`work_order_id` text NOT NULL,
	`accepted_by` text NOT NULL,
	`justification` text NOT NULL,
	`accepted_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`accepted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `nonconformity_wo_idx` ON `nonconformity_acceptances` (`work_order_id`);--> statement-breakpoint
ALTER TABLE `executions` ADD `scan_method` text;--> statement-breakpoint
ALTER TABLE `executions` ADD `late_justification` text;--> statement-breakpoint
ALTER TABLE `work_orders` ADD `extra_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- ADR 0022: EN_EJECUCION y PENDIENTE_VERIFICACION_BIOMEDICA salen del flujo.
UPDATE `work_orders` SET `status` = 'pending_atp', `updated_at` = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE `status` = 'in_progress';--> statement-breakpoint
UPDATE `work_orders` SET `status` = 'pending_handover', `updated_at` = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE `status` = 'pending_biomed';--> statement-breakpoint
-- ADR 0022: fotos opcionales y registro tardío de 12 h (EJEMPLO, configurable). Nueva versión de cada clave.
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'photos.required', '{"value":false,"source":"ADR 0022"}', COALESCE(MAX(`version`), 0) + 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM `settings` WHERE `key` = 'photos.required';--> statement-breakpoint
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'records.max_backdate_hours', '{"value":12,"isExample":true,"source":"ADR 0022"}', COALESCE(MAX(`version`), 0) + 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM `settings` WHERE `key` = 'records.max_backdate_hours';--> statement-breakpoint
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'photos.max_per_order', '{"value":4,"isExample":true,"source":"ADR 0022"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE NOT EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'photos.max_per_order');--> statement-breakpoint
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'equipment.blocking_functional_states', '{"value":["No funciona"],"isExample":true,"source":"ADR 0022"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE NOT EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'equipment.blocking_functional_states');--> statement-breakpoint
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'issues.reasons', '{"value":[{"code":"room_occupied","label":"Habitación ocupada"},{"code":"patient_isolation","label":"Paciente en aislamiento"},{"code":"equipment_in_use","label":"Equipo en uso"},{"code":"missing_supplies","label":"Falta de insumos"},{"code":"access_denied","label":"Acceso negado"},{"code":"other","label":"Otro"}],"isExample":true,"source":"§4.3"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE NOT EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'issues.reasons');
--> statement-breakpoint
-- Los registros de campo y las aceptaciones no se modifican ni se borran (§3, ALCOA+).
CREATE TRIGGER `equipment_checks_append_only` BEFORE UPDATE ON `equipment_checks`
BEGIN
	SELECT RAISE(ABORT, 'equipment_checks es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `equipment_checks_no_delete` BEFORE DELETE ON `equipment_checks`
BEGIN
	SELECT RAISE(ABORT, 'equipment_checks es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `nonconformity_append_only` BEFORE UPDATE ON `nonconformity_acceptances`
BEGIN
	SELECT RAISE(ABORT, 'nonconformity_acceptances es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `nonconformity_no_delete` BEFORE DELETE ON `nonconformity_acceptances`
BEGIN
	SELECT RAISE(ABORT, 'nonconformity_acceptances es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `evidence_photos_no_delete` BEFORE DELETE ON `evidence_photos`
BEGIN
	SELECT RAISE(ABORT, 'evidence_photos no admite borrado físico');
END;
