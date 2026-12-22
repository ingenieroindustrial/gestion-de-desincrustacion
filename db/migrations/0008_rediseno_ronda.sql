CREATE TABLE `round_equipment` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`sort_order` integer NOT NULL,
	`name` text NOT NULL,
	`serial` text,
	`physical_state` text,
	`functional_state` text,
	`report_number` text,
	`notes` text,
	FOREIGN KEY (`round_id`) REFERENCES `rounds`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `round_equipment_round_idx` ON `round_equipment` (`round_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `round_readings` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`sort_order` integer NOT NULL,
	`surface` text NOT NULL,
	`rlu` integer NOT NULL,
	`meets` integer NOT NULL,
	`retest_rlu` integer,
	`retest_meets` integer,
	`notes` text,
	FOREIGN KEY (`round_id`) REFERENCES `rounds`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `round_readings_round_idx` ON `round_readings` (`round_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `round_signatures` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`role` text NOT NULL,
	`full_name` text NOT NULL,
	`job_title` text,
	`document` text,
	`signature_svg` text NOT NULL,
	`content_sha256` text NOT NULL,
	`policy_id` text,
	`captured_by` text NOT NULL,
	`signed_at` text NOT NULL,
	`received_at` text NOT NULL,
	`voided_at` text,
	`voided_by` text,
	`void_reason` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`round_id`) REFERENCES `rounds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`policy_id`) REFERENCES `signature_policies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`captured_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `round_signatures_role_uq` ON `round_signatures` (`round_id`,`role`) WHERE voided_at IS NULL;--> statement-breakpoint
CREATE TABLE `rounds` (
	`id` text PRIMARY KEY NOT NULL,
	`work_order_id` text NOT NULL,
	`round_date` text NOT NULL,
	`start_time` text,
	`end_time` text,
	`specific_location` text NOT NULL,
	`other_notes` text,
	`battery_connected` integer,
	`battery_reason` text,
	`filled_by` text NOT NULL,
	`captured_at` text NOT NULL,
	`received_at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`work_order_id`) REFERENCES `work_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`filled_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rounds_work_order_uq` ON `rounds` (`work_order_id`);--> statement-breakpoint
CREATE TABLE `visit_history` (
	`asset_id` text NOT NULL,
	`date` text NOT NULL,
	`source` text NOT NULL,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `visit_history_uq` ON `visit_history` (`asset_id`,`date`);--> statement-breakpoint
ALTER TABLE `work_orders` ADD `done_at` text;--> statement-breakpoint
ALTER TABLE `work_orders` ADD `done_by` text REFERENCES users(id);--> statement-breakpoint
-- Estados simplificados (ADR 0028): pendiente, realizada, cerrada y cancelada.
UPDATE `work_orders` SET
	`done_at` = CASE `status`
		WHEN 'closed' THEN COALESCE(`closed_at`, `updated_at`)
		ELSE COALESCE((SELECT MIN(e.captured_at) FROM executions e WHERE e.work_order_id = work_orders.id), `updated_at`) END
	WHERE `status` IN ('in_progress', 'pending_atp', 'rework', 'escalated', 'pending_biomed', 'unfit', 'pending_handover', 'closed');
--> statement-breakpoint
UPDATE `work_orders` SET `status` = 'done'
	WHERE `status` IN ('in_progress', 'pending_atp', 'rework', 'escalated', 'pending_biomed', 'unfit', 'pending_handover');
--> statement-breakpoint
UPDATE `work_orders` SET `status` = 'scheduled' WHERE `status` IN ('assigned', 'not_executed');
--> statement-breakpoint
-- Un solo equipo realiza todas las órdenes (ADR 0028): la cuadrilla y el operario ya no se asignan.
UPDATE `work_orders` SET `crew_id` = NULL, `assignee_id` = NULL WHERE `crew_id` IS NOT NULL OR `assignee_id` IS NOT NULL;
--> statement-breakpoint
-- Guardar o firmar una ronda siempre toca `rounds`: ese cambio marca el día para recalcular los indicadores.
CREATE TRIGGER `kpi_dirty_rounds_insert` AFTER INSERT ON `rounds`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT w.scheduled_date, a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL
	FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE w.id = NEW.work_order_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `kpi_dirty_rounds_update` AFTER UPDATE ON `rounds`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT w.scheduled_date, a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL
	FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE w.id = NEW.work_order_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `rounds_no_delete` BEFORE DELETE ON `rounds`
BEGIN
	SELECT RAISE(ABORT, 'Las rondas no se borran');
END;
--> statement-breakpoint
CREATE TRIGGER `round_signatures_no_delete` BEFORE DELETE ON `round_signatures`
BEGIN
	SELECT RAISE(ABORT, 'Las firmas no se borran: se anulan');
END;
--> statement-breakpoint
-- Los indicadores de los flujos retirados se recalculan con las definiciones nuevas.
DELETE FROM `kpi_daily`;
--> statement-breakpoint
INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT DISTINCT w.scheduled_date, a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL
	FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE true
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
--> statement-breakpoint
-- Meta de EJEMPLO para el indicador nuevo.
INSERT INTO `kpi_targets` (id, kpi_key, unit_id, target_x1000, valid_from, is_example)
	SELECT '019b2a00-0000-7000-8000-00008c1f5a10', 'signed_rounds', NULL, 950, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 1
	WHERE NOT EXISTS (SELECT 1 FROM `kpi_targets` WHERE kpi_key = 'signed_rounds');
--> statement-breakpoint
-- La ronda la firman quien entrega, quien recibe y quien revisa (ADR 0029): si sigue vigente el
-- texto de EJEMPLO del acta, que solo servía para quien recibe, se publica uno para los tres.
INSERT INTO `signature_policies` (`id`, `version`, `title`, `body`, `acceptance_text`, `is_example`, `published_by`, `published_at`)
	SELECT '019b2a00-0000-7000-8000-000000000029', p.version + 1, p.title, 'EJEMPLO — validar con el área jurídica.

1. Alcance. Esta política regula la firma electrónica de la ronda de actividades de desincrustación de habitaciones y equipos biomédicos.
2. Marco legal. Se aplica la Ley 527 de 1999 y el Decreto 2364 de 2012, compilado en el Decreto Único Reglamentario 1074 de 2015.
3. Identificación. Quien entrega, quien recibe y quien revisa escriben su nombre y su cargo, y firman en la pantalla.
4. Integridad. Cada firma guarda la hora y el resumen criptográfico (SHA-256) de la ronda que la persona vio. Una ronda cerrada solo admite adendas.', 'Leí el contenido de esta ronda y lo confirmo. Firmo de forma electrónica según la política vigente de la clínica.', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now')
	FROM `signature_policies` p WHERE p.version = (SELECT MAX(version) FROM `signature_policies`) AND p.is_example = 1;
