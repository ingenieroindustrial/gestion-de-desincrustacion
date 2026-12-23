CREATE TABLE `cycles` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`batch_id` text NOT NULL,
	`cancelled_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`batch_id`) REFERENCES `schedule_batches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cycles_site_start_uq` ON `cycles` (`site_id`,`starts_on`) WHERE cancelled_at IS NULL;--> statement-breakpoint
ALTER TABLE `work_orders` ADD `cycle_id` text;--> statement-breakpoint
CREATE INDEX `work_orders_cycle_idx` ON `work_orders` (`cycle_id`);--> statement-breakpoint
CREATE INDEX `work_orders_done_at_idx` ON `work_orders` (`done_at`) WHERE done_at IS NOT NULL;
--> statement-breakpoint
-- Los indicadores cuentan lo realizado en el día en que se hizo, y lo que no, en su fecha límite (ADR 0046).
DROP TRIGGER `kpi_dirty_wo_insert`;
--> statement-breakpoint
DROP TRIGGER `kpi_dirty_wo_update`;
--> statement-breakpoint
DROP TRIGGER `kpi_dirty_rounds_insert`;
--> statement-breakpoint
DROP TRIGGER `kpi_dirty_rounds_update`;
--> statement-breakpoint
CREATE TRIGGER `kpi_dirty_wo_insert` AFTER INSERT ON `work_orders`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT COALESCE(date(NEW.done_at, '-5 hours'), NEW.scheduled_date), a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL FROM assets a WHERE a.id = NEW.asset_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `kpi_dirty_wo_update` AFTER UPDATE OF status, scheduled_date, done_at, closed_at, asset_id, staged, cancel_reason ON `work_orders`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT COALESCE(date(OLD.done_at, '-5 hours'), OLD.scheduled_date), a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL FROM assets a WHERE a.id = OLD.asset_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT COALESCE(date(NEW.done_at, '-5 hours'), NEW.scheduled_date), a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL FROM assets a WHERE a.id = NEW.asset_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `kpi_dirty_rounds_insert` AFTER INSERT ON `rounds`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT COALESCE(date(w.done_at, '-5 hours'), w.scheduled_date), a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL
	FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE w.id = NEW.work_order_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `kpi_dirty_rounds_update` AFTER UPDATE ON `rounds`
BEGIN
	INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT COALESCE(date(w.done_at, '-5 hours'), w.scheduled_date), a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL
	FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE w.id = NEW.work_order_id
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
END;
--> statement-breakpoint
-- Los agregados se recalculan con la fecha nueva.
DELETE FROM `kpi_daily`;
--> statement-breakpoint
INSERT INTO kpi_dirty (date, unit_id, marked_at, claim)
	SELECT DISTINCT COALESCE(date(w.done_at, '-5 hours'), w.scheduled_date), a.unit_id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL
	FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE true
	ON CONFLICT (date, unit_id) DO UPDATE SET marked_at = excluded.marked_at, claim = NULL;
