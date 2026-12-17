CREATE TABLE `kpi_dirty` (
	`date` text NOT NULL,
	`unit_id` text NOT NULL,
	`marked_at` text NOT NULL,
	`claim` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `kpi_dirty_uq` ON `kpi_dirty` (`date`,`unit_id`);--> statement-breakpoint
CREATE TABLE `notification_preferences` (
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`enabled` integer NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_preferences_uq` ON `notification_preferences` (`user_id`,`kind`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`entity_id` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`link` text,
	`read_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_user_kind_entity_uq` ON `notifications` (`user_id`,`kind`,`entity_id`);--> statement-breakpoint
CREATE INDEX `notifications_user_created_idx` ON `notifications` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `report_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`period` text NOT NULL,
	`site_id` text,
	`body` text NOT NULL,
	`author_id` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `report_notes_period_idx` ON `report_notes` (`period`,`created_at`);--> statement-breakpoint
CREATE INDEX `work_orders_date_idx` ON `work_orders` (`scheduled_date`);--> statement-breakpoint
-- Marcas de recálculo de los agregados diarios (ADR 0024).
CREATE TRIGGER `kpi_dirty_wo_insert` AFTER INSERT ON `work_orders`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT NEW.scheduled_date, a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL FROM assets a WHERE a.id = NEW.asset_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `kpi_dirty_wo_update` AFTER UPDATE OF status, scheduled_date, crew_id, closed_at, attempt, rework_count, asset_id, staged, cancel_reason ON `work_orders`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT OLD.scheduled_date, a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL FROM assets a WHERE a.id = OLD.asset_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT NEW.scheduled_date, a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL FROM assets a WHERE a.id = NEW.asset_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `kpi_dirty_atp_readings_insert` AFTER INSERT ON `atp_readings`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT w.scheduled_date, a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL
	FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE w.id = NEW.work_order_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `kpi_dirty_equipment_checks_insert` AFTER INSERT ON `equipment_checks`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT w.scheduled_date, a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL
	FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE w.id = NEW.work_order_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `kpi_dirty_nonconformity_acceptances_insert` AFTER INSERT ON `nonconformity_acceptances`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT w.scheduled_date, a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL
	FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE w.id = NEW.work_order_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
-- Parámetros nuevos de la fase 4 (EJEMPLO — validar con el Comité de Infecciones).
INSERT OR IGNORE INTO `settings` (key, value_json, version, changed_by, changed_at) VALUES ('alerts.signature_pending_hours', '{"value":24,"isExample":true,"source":"ADR 0024"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (key, value_json, version, changed_by, changed_at) VALUES ('alerts.due_soon_hours', '{"value":24,"isExample":true,"source":"ADR 0024"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (key, value_json, version, changed_by, changed_at) VALUES ('alerts.supplies_expiring_days', '{"value":15,"isExample":true,"source":"ADR 0024"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (key, value_json, version, changed_by, changed_at) VALUES ('alerts.unfit_open_hours', '{"value":24,"isExample":true,"source":"ADR 0024"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (key, value_json, version, changed_by, changed_at) VALUES ('notifications.daily_summary_time', '{"value":"06:30","isExample":true,"source":"ADR 0024"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
-- Metas de EJEMPLO para los indicadores nuevos, si aún no tienen.
INSERT INTO `kpi_targets` (id, kpi_key, unit_id, target_x1000, valid_from, is_example) SELECT '019b2a00-0000-7000-8000-0000938d4a8a', 'program_compliance_gross', NULL, 900, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 1 WHERE NOT EXISTS (SELECT 1 FROM `kpi_targets` WHERE kpi_key = 'program_compliance_gross');
--> statement-breakpoint
INSERT INTO `kpi_targets` (id, kpi_key, unit_id, target_x1000, valid_from, is_example) SELECT '019b2a00-0000-7000-8000-000086af11dc', 'unfit_rate', NULL, 50, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 1 WHERE NOT EXISTS (SELECT 1 FROM `kpi_targets` WHERE kpi_key = 'unfit_rate');
--> statement-breakpoint
INSERT INTO `kpi_targets` (id, kpi_key, unit_id, target_x1000, valid_from, is_example) SELECT '019b2a00-0000-7000-8000-00000333ca56', 'accepted_nc_rate', NULL, 50, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 1 WHERE NOT EXISTS (SELECT 1 FROM `kpi_targets` WHERE kpi_key = 'accepted_nc_rate');
--> statement-breakpoint
INSERT INTO `kpi_targets` (id, kpi_key, unit_id, target_x1000, valid_from, is_example) SELECT '019b2a00-0000-7000-8000-000026a4a4b1', 'coverage', NULL, 950, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 1 WHERE NOT EXISTS (SELECT 1 FROM `kpi_targets` WHERE kpi_key = 'coverage');
--> statement-breakpoint
-- Reconstrucción completa de los agregados con la definición de la fase 4.
DELETE FROM `kpi_daily`;
--> statement-breakpoint
INSERT INTO kpi_daily (date, unit_id, asset_type_id, crew_id, metric_key, numerator, denominator)
WITH cfg AS (
	SELECT COALESCE((SELECT json_extract(value_json, '$.value') FROM settings
		WHERE key = 'atp.caution_counts_as_pass' ORDER BY version DESC LIMIT 1), 1) AS caution_ok
),
od AS MATERIALIZED (
	SELECT w.id, w.scheduled_date AS d, a.unit_id AS u, a.asset_type_id AS t, COALESCE(w.crew_id, '') AS c,
		w.status,
		CASE WHEN w.status = 'closed' THEN 1 ELSE 0 END AS closed,
		CASE WHEN w.status = 'cancelled' AND w.cancel_reason IS NOT NULL THEN 1 ELSE 0 END AS justified_cancel,
		CASE WHEN w.status = 'closed' AND w.closed_at <= w.window_end THEN 1 ELSE 0 END AS on_time,
		(SELECT MAX(r.attempt) FROM atp_readings r WHERE r.work_order_id = w.id) AS max_attempt,
		(SELECT COUNT(*) FROM atp_readings r WHERE r.work_order_id = w.id) AS readings,
		(SELECT COUNT(*) FROM atp_readings r, cfg WHERE r.work_order_id = w.id
			AND (r.band = 'pass' OR (r.band = 'caution' AND cfg.caution_ok = 1))) AS readings_ok,
		EXISTS (SELECT 1 FROM atp_readings r, cfg WHERE r.work_order_id = w.id AND r.attempt = 1
			AND (r.band = 'fail' OR (r.band = 'caution' AND cfg.caution_ok = 0))) AS first_fail,
		EXISTS (SELECT 1 FROM equipment_checks e WHERE e.work_order_id = w.id) AS eq_checked,
		EXISTS (SELECT 1 FROM equipment_checks e WHERE e.work_order_id = w.id AND e.unfit = 1) AS eq_unfit,
		EXISTS (SELECT 1 FROM nonconformity_acceptances n WHERE n.work_order_id = w.id) AS accepted
	FROM work_orders w JOIN assets a ON a.id = w.asset_id
	WHERE w.staged = 0 AND COALESCE(w.cancel_reason, '') <> 'batch_undone'
)
SELECT d, u, t, c, m.value, SUM(CASE m.value WHEN 'program_compliance' THEN closed WHEN 'program_compliance_gross' THEN closed WHEN 'timeliness' THEN on_time WHEN 'atp_first_pass' THEN CASE WHEN readings > 0 AND first_fail = 0 THEN 1 ELSE 0 END WHEN 'checkpoint_pass' THEN readings_ok WHEN 'rework_rate' THEN CASE WHEN max_attempt > 1 THEN 1 ELSE 0 END WHEN 'attempts_to_pass' THEN CASE WHEN readings > 0 AND status IN ('pending_handover', 'closed') THEN max_attempt ELSE 0 END WHEN 'unfit_rate' THEN eq_unfit WHEN 'accepted_nc_rate' THEN accepted END) AS num, SUM(CASE m.value WHEN 'program_compliance' THEN CASE WHEN justified_cancel = 1 THEN 0 ELSE 1 END WHEN 'program_compliance_gross' THEN 1 WHEN 'timeliness' THEN closed WHEN 'atp_first_pass' THEN CASE WHEN readings > 0 THEN 1 ELSE 0 END WHEN 'checkpoint_pass' THEN readings WHEN 'rework_rate' THEN CASE WHEN readings > 0 THEN 1 ELSE 0 END WHEN 'attempts_to_pass' THEN CASE WHEN readings > 0 AND status IN ('pending_handover', 'closed') THEN 1 ELSE 0 END WHEN 'unfit_rate' THEN eq_checked WHEN 'accepted_nc_rate' THEN CASE WHEN readings > 0 THEN 1 ELSE 0 END END) AS den
FROM od CROSS JOIN json_each('["program_compliance","program_compliance_gross","timeliness","atp_first_pass","checkpoint_pass","rework_rate","attempts_to_pass","unfit_rate","accepted_nc_rate"]') m
GROUP BY d, u, t, c, m.value HAVING den > 0;
