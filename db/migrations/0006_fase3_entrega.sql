CREATE TABLE `addenda` (
	`id` text PRIMARY KEY NOT NULL,
	`work_order_id` text NOT NULL,
	`reason` text NOT NULL,
	`body` text NOT NULL,
	`signed_by` text NOT NULL,
	`signed_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`signed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `addenda_wo_idx` ON `addenda` (`work_order_id`,`signed_at`);--> statement-breakpoint
CREATE TABLE `handover_certificates` (
	`id` text PRIMARY KEY NOT NULL,
	`handover_id` text NOT NULL,
	`work_order_id` text NOT NULL,
	`verification_code` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`pdf_key` text,
	`pdf_sha256` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`generated_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`handover_id`) REFERENCES `handovers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `handover_certificates_code_uq` ON `handover_certificates` (`verification_code`);--> statement-breakpoint
CREATE UNIQUE INDEX `handover_certificates_handover_uq` ON `handover_certificates` (`handover_id`);--> statement-breakpoint
CREATE INDEX `handover_certificates_wo_idx` ON `handover_certificates` (`work_order_id`);--> statement-breakpoint
CREATE TABLE `handovers` (
	`id` text PRIMARY KEY NOT NULL,
	`work_order_id` text NOT NULL,
	`attempt` integer NOT NULL,
	`outcome` text NOT NULL,
	`presented_by` text NOT NULL,
	`receiver_kind` text,
	`receiver_user_id` text,
	`receiver_name` text,
	`receiver_document_type` text,
	`receiver_document_number` text,
	`receiver_job_title` text,
	`receiver_unit` text,
	`rejection_reason` text,
	`signature_svg_key` text,
	`signature_png_key` text,
	`signature_sha256` text,
	`payload_json` text,
	`payload_sha256` text,
	`policy_version` integer,
	`ip` text,
	`user_agent` text,
	`geo_json` text,
	`signed_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`presented_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`receiver_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `handovers_wo_idx` ON `handovers` (`work_order_id`,`signed_at`);--> statement-breakpoint
CREATE TABLE `signature_policies` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`acceptance_text` text NOT NULL,
	`is_example` integer DEFAULT false NOT NULL,
	`published_by` text,
	`published_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`published_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `signature_policies_version_uq` ON `signature_policies` (`version`);--> statement-breakpoint
ALTER TABLE `users` ADD `pin_failed_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `pin_locked_until` text;--> statement-breakpoint
-- Política de firma de ejemplo (ADR 0023). El Administrador publica la versión que apruebe la clínica.
INSERT INTO `signature_policies` (`id`, `version`, `title`, `body`, `acceptance_text`, `is_example`, `published_by`, `published_at`)
	SELECT '0193e000-0000-7000-8000-000000000023', 1, 'Política de firma electrónica (EJEMPLO)', 'EJEMPLO — validar con el área jurídica.

1. Alcance. Esta política regula la firma electrónica del acta de entrega de la desincrustación de habitaciones y equipos biomédicos.
2. Marco legal. Se aplica la Ley 527 de 1999 y el Decreto 2364 de 2012, compilado en el Decreto Único Reglamentario 1074 de 2015.
3. Identificación. Quien recibe se identifica con su PIN personal si es usuario del sistema, o con nombre, documento, cargo y servicio si no lo es.
4. Integridad. Cada entrega guarda la hora del servidor, la firma manuscrita y el resumen criptográfico (SHA-256) de la orden completa. Cualquier cambio posterior se registra como adenda.
5. Verificación. El acta incluye un código QR que permite confirmar su autenticidad sin exponer datos personales.', 'Recibo a satisfacción la desincrustación descrita en este resumen. Firmo de forma electrónica según la política vigente de la clínica.', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now')
	WHERE NOT EXISTS (SELECT 1 FROM `signature_policies`);--> statement-breakpoint
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'handover.rejection_counts_as_rework', '{"value":false,"isExample":true,"source":"ADR 0023"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE NOT EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'handover.rejection_counts_as_rework');--> statement-breakpoint
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'handover.geolocation', '{"value":false,"isExample":true,"source":"ADR 0023"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE NOT EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'handover.geolocation');--> statement-breakpoint
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'handover.pin_max_failures', '{"value":5,"isExample":true,"source":"ADR 0023"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE NOT EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'handover.pin_max_failures');--> statement-breakpoint
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'handover.pin_lockout_minutes', '{"value":15,"isExample":true,"source":"ADR 0023"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE NOT EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'handover.pin_lockout_minutes');--> statement-breakpoint
-- Las entregas, las adendas y las políticas publicadas no se modifican ni se borran (ADR 0023).
CREATE TRIGGER `handovers_append_only` BEFORE UPDATE ON `handovers`
BEGIN
	SELECT RAISE(ABORT, 'handovers es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `handovers_no_delete` BEFORE DELETE ON `handovers`
BEGIN
	SELECT RAISE(ABORT, 'handovers es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `addenda_append_only` BEFORE UPDATE ON `addenda`
BEGIN
	SELECT RAISE(ABORT, 'addenda es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `addenda_no_delete` BEFORE DELETE ON `addenda`
BEGIN
	SELECT RAISE(ABORT, 'addenda es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `signature_policies_append_only` BEFORE UPDATE ON `signature_policies`
BEGIN
	SELECT RAISE(ABORT, 'signature_policies es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `signature_policies_no_delete` BEFORE DELETE ON `signature_policies`
BEGIN
	SELECT RAISE(ABORT, 'signature_policies es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `handover_certificates_no_delete` BEFORE DELETE ON `handover_certificates`
BEGIN
	SELECT RAISE(ABORT, 'handover_certificates no admite borrado');
END;
