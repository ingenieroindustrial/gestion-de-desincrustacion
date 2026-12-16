import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { assets, checkpoints, luminometers, swabLots, thresholdSets } from "./catalog.ts";
import { id, timestamps } from "./common.ts";
import { crews, users } from "./people.ts";

const STATUSES = [
	"scheduled",
	"assigned",
	"in_progress",
	"pending_atp",
	"rework",
	"escalated",
	"pending_biomed",
	"unfit",
	"pending_handover",
	"closed",
	"not_executed",
	"cancelled",
] as const;

/** Orden de desincrustación (§7). Los registros operativos nunca se borran. */
export const workOrders = sqliteTable(
	"work_orders",
	{
		id: id(),
		code: text("code").notNull(),
		assetId: text("asset_id")
			.notNull()
			.references(() => assets.id),
		kind: text("kind", {
			enum: ["scheduled", "terminal", "isolation", "outbreak", "request"],
		}).notNull(),
		priority: integer("priority").notNull().default(3),
		scheduledDate: text("scheduled_date").notNull(),
		windowStart: text("window_start").notNull(),
		windowEnd: text("window_end").notNull(),
		status: text("status", { enum: STATUSES }).notNull().default("scheduled"),
		crewId: text("crew_id").references(() => crews.id),
		assigneeId: text("assignee_id").references(() => users.id),
		planId: text("plan_id"),
		batchId: text("batch_id"),
		attempt: integer("attempt").notNull().default(1),
		reworkCount: integer("rework_count").notNull().default(0),
		versionsSnapshotJson: text("versions_snapshot_json").notNull(),
		closedAt: text("closed_at"),
		...timestamps,
	},
	(t) => [
		uniqueIndex("work_orders_code_uq").on(t.code),
		index("work_orders_status_date_idx").on(t.status, t.scheduledDate),
		index("work_orders_asset_date_idx").on(t.assetId, t.scheduledDate),
		index("work_orders_assignee_date_idx").on(t.assigneeId, t.scheduledDate),
	],
);

export const executions = sqliteTable(
	"executions",
	{
		id: id(),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		attempt: integer("attempt").notNull(),
		startedAt: text("started_at").notNull(),
		finishedAt: text("finished_at"),
		executedBy: text("executed_by")
			.notNull()
			.references(() => users.id),
		checklistJson: text("checklist_json"),
		notes: text("notes"),
		capturedAt: text("captured_at").notNull(),
		receivedAt: text("received_at").notNull(),
		...timestamps,
	},
	(t) => [index("executions_wo_idx").on(t.workOrderId, t.attempt)],
);

/** Lectura ATP: un valor RLU por punto e intento, con la banda y la versión usadas (§4.4). */
export const atpReadings = sqliteTable(
	"atp_readings",
	{
		id: id(),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		attempt: integer("attempt").notNull(),
		checkpointId: text("checkpoint_id")
			.notNull()
			.references(() => checkpoints.id),
		rlu: integer("rlu").notNull(),
		band: text("band", { enum: ["pass", "caution", "fail"] }).notNull(),
		thresholdSetId: text("threshold_set_id")
			.notNull()
			.references(() => thresholdSets.id),
		luminometerId: text("luminometer_id")
			.notNull()
			.references(() => luminometers.id),
		swabLotId: text("swab_lot_id")
			.notNull()
			.references(() => swabLots.id),
		measuredBy: text("measured_by")
			.notNull()
			.references(() => users.id),
		measuredAt: text("measured_at").notNull(),
		capturedAt: text("captured_at").notNull(),
		receivedAt: text("received_at").notNull(),
		...timestamps,
	},
	(t) => [
		index("atp_readings_checkpoint_measured_idx").on(t.checkpointId, t.measuredAt),
		index("atp_readings_wo_attempt_idx").on(t.workOrderId, t.attempt),
	],
);

/** Bitácora solo de inserción (§4.10). No tiene `updated_at` a propósito. */
export const auditLog = sqliteTable(
	"audit_log",
	{
		id: id(),
		actorId: text("actor_id"),
		action: text("action").notNull(),
		entity: text("entity").notNull(),
		entityId: text("entity_id").notNull(),
		diffJson: text("diff_json"),
		ip: text("ip"),
		userAgent: text("user_agent"),
		requestId: text("request_id"),
		at: text("at").notNull(),
	},
	(t) => [index("audit_log_entity_idx").on(t.entity, t.entityId)],
);

/** Configuración versionada y auditada (§4.11). */
export const settings = sqliteTable(
	"settings",
	{
		key: text("key").notNull(),
		valueJson: text("value_json").notNull(),
		version: integer("version").notNull(),
		changedBy: text("changed_by"),
		changedAt: text("changed_at").notNull(),
	},
	(t) => [uniqueIndex("settings_key_version_uq").on(t.key, t.version)],
);

export const kpiTargets = sqliteTable("kpi_targets", {
	id: id(),
	kpiKey: text("kpi_key").notNull(),
	unitId: text("unit_id"),
	target: integer("target_x1000").notNull(),
	validFrom: text("valid_from").notNull(),
	isExample: integer("is_example", { mode: "boolean" }).notNull().default(false),
});

/** Agregados diarios para el tablero (§4.7). */
export const kpiDaily = sqliteTable(
	"kpi_daily",
	{
		date: text("date").notNull(),
		unitId: text("unit_id").notNull(),
		assetTypeId: text("asset_type_id").notNull(),
		crewId: text("crew_id").notNull().default(""),
		metricKey: text("metric_key").notNull(),
		numerator: integer("numerator").notNull(),
		denominator: integer("denominator").notNull(),
	},
	(t) => [
		uniqueIndex("kpi_daily_uq").on(t.date, t.unitId, t.assetTypeId, t.crewId, t.metricKey),
		index("kpi_daily_metric_date_idx").on(t.metricKey, t.date),
	],
);
