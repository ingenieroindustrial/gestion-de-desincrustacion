import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { assets, checkpoints, luminometers, sites, swabLots, thresholdSets } from "./catalog.ts";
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
		/** Intentos extra autorizados por Coordinación desde ESCALADA. */
		extraAttempts: integer("extra_attempts").notNull().default(0),
		versionsSnapshotJson: text("versions_snapshot_json").notNull(),
		closedAt: text("closed_at"),
		notes: text("notes"),
		/** Motivo de cancelación; `batch_undone` marca las OD de un lote deshecho (ADR 0020). */
		cancelReason: text("cancel_reason"),
		requestId: text("request_id"),
		/** OD de un lote en preparación: ninguna consulta operativa la muestra (ADR 0019). */
		staged: integer("staged", { mode: "boolean" }).notNull().default(false),
		...timestamps,
	},
	(t) => [
		uniqueIndex("work_orders_code_uq").on(t.code),
		index("work_orders_status_date_idx").on(t.status, t.scheduledDate),
		index("work_orders_asset_date_idx").on(t.assetId, t.scheduledDate),
		index("work_orders_assignee_date_idx").on(t.assigneeId, t.scheduledDate),
		index("work_orders_crew_date_idx").on(t.crewId, t.scheduledDate),
		index("work_orders_batch_idx").on(t.batchId),
	],
);

/** Motivo de cancelación reservado para las OD de un lote deshecho (ADR 0020). */
export const BATCH_UNDONE_REASON = "batch_undone";

/**
 * Plan de programación masiva (§4.2): qué activos, con qué recurrencia (RRULE) y en qué vigencia.
 * `selection_json` se valida con `planSelectionSchema` (src/shared).
 */
export const schedulePlans = sqliteTable(
	"schedule_plans",
	{
		id: id(),
		name: text("name").notNull(),
		siteId: text("site_id")
			.notNull()
			.references(() => sites.id),
		selectionJson: text("selection_json").notNull(),
		rrule: text("rrule").notNull(),
		windowStart: text("window_start"),
		windowEnd: text("window_end"),
		startsOn: text("starts_on").notNull(),
		endsOn: text("ends_on").notNull(),
		distributeByCrew: integer("distribute_by_crew", { mode: "boolean" }).notNull().default(true),
		active: integer("active", { mode: "boolean" }).notNull().default(true),
		...timestamps,
	},
	(t) => [index("schedule_plans_site_idx").on(t.siteId)],
);

export const BATCH_SOURCES = ["plan", "import", "bulk_edit"] as const;
export const BATCH_STATUSES = ["staging", "active", "undone", "discarded"] as const;

/** Lote de programación (ADR 0019 y 0020): agrupa las OD de un plan, una importación o una acción masiva. */
export const scheduleBatches = sqliteTable(
	"schedule_batches",
	{
		id: id(),
		source: text("source", { enum: BATCH_SOURCES }).notNull(),
		planId: text("plan_id").references(() => schedulePlans.id),
		siteId: text("site_id")
			.notNull()
			.references(() => sites.id),
		status: text("status", { enum: BATCH_STATUSES }).notNull().default("staging"),
		expectedChunks: integer("expected_chunks").notNull().default(1),
		receivedChunks: integer("received_chunks").notNull().default(0),
		workOrderCount: integer("work_order_count").notNull().default(0),
		summaryJson: text("summary_json"),
		activatedAt: text("activated_at"),
		undoneAt: text("undone_at"),
		undoneBy: text("undone_by").references(() => users.id),
		...timestamps,
	},
	(t) => [index("schedule_batches_site_created_idx").on(t.siteId, t.createdAt)],
);

export const REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;

/** Solicitud ad hoc de un jefe de servicio (§4.2). No guarda datos de pacientes. */
export const requests = sqliteTable(
	"requests",
	{
		id: id(),
		assetId: text("asset_id")
			.notNull()
			.references(() => assets.id),
		requestedBy: text("requested_by")
			.notNull()
			.references(() => users.id),
		kind: text("kind", { enum: ["terminal", "isolation", "outbreak", "request"] }).notNull(),
		urgent: integer("urgent", { mode: "boolean" }).notNull().default(false),
		reason: text("reason").notNull(),
		status: text("status", { enum: REQUEST_STATUSES }).notNull().default("pending"),
		workOrderId: text("work_order_id").references(() => workOrders.id),
		decidedBy: text("decided_by").references(() => users.id),
		decidedAt: text("decided_at"),
		decisionNote: text("decision_note"),
		...timestamps,
	},
	(t) => [index("requests_status_created_idx").on(t.status, t.createdAt)],
);

/** Filtros guardados por usuario para la tabla de programación (§4.2). */
export const savedFilters = sqliteTable(
	"saved_filters",
	{
		id: id(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id),
		view: text("view").notNull(),
		name: text("name").notNull(),
		queryJson: text("query_json").notNull(),
		...timestamps,
	},
	(t) => [index("saved_filters_user_view_idx").on(t.userId, t.view)],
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
		/** Cómo se confirmó el activo: escaneando el QR o buscando por código (ADR 0022). */
		scanMethod: text("scan_method", { enum: ["qr", "code"] }),
		/** Justificación de un registro tardío (§4.3, ALCOA+). */
		lateJustification: text("late_justification"),
		capturedAt: text("captured_at").notNull(),
		receivedAt: text("received_at").notNull(),
		...timestamps,
	},
	(t) => [index("executions_wo_idx").on(t.workOrderId, t.attempt)],
);

/** Novedad: la OD no se pudo ejecutar (§4.3). Queda con una fecha sugerida para reprogramar. */
export const issues = sqliteTable(
	"issues",
	{
		id: id(),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		reasonCode: text("reason_code").notNull(),
		reasonLabel: text("reason_label").notNull(),
		detail: text("detail"),
		suggestedDate: text("suggested_date").notNull(),
		reportedBy: text("reported_by")
			.notNull()
			.references(() => users.id),
		lateJustification: text("late_justification"),
		capturedAt: text("captured_at").notNull(),
		receivedAt: text("received_at").notNull(),
		...timestamps,
	},
	(t) => [index("issues_wo_idx").on(t.workOrderId)],
);

/** Foto del antes o el después (§4.3). El binario vive en R2 privado; aquí solo la referencia. */
export const evidencePhotos = sqliteTable(
	"evidence_photos",
	{
		id: id(),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		attempt: integer("attempt").notNull(),
		kind: text("kind", { enum: ["before", "after", "luminometer_screen"] }).notNull(),
		r2Key: text("r2_key").notNull(),
		sha256: text("sha256").notNull(),
		contentType: text("content_type").notNull(),
		bytes: integer("bytes").notNull(),
		uploadedBy: text("uploaded_by")
			.notNull()
			.references(() => users.id),
		capturedAt: text("captured_at").notNull(),
		receivedAt: text("received_at").notNull(),
		...timestamps,
	},
	(t) => [index("evidence_photos_wo_idx").on(t.workOrderId)],
);

/**
 * Estado de cada equipo registrado por Biomédica en la OD (ADR 0018 y 0022):
 * al registrar la ejecución y al reverificar un NO_APTO. Solo inserción.
 */
export const equipmentChecks = sqliteTable(
	"equipment_checks",
	{
		id: id(),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		assetId: text("asset_id")
			.notNull()
			.references(() => assets.id),
		stage: text("stage", { enum: ["execution", "reverification"] }).notNull(),
		physicalState: text("physical_state").notNull(),
		functionalState: text("functional_state").notNull(),
		maintenanceReport: text("maintenance_report"),
		notes: text("notes"),
		/** El estado funcional bloquea la entrega (lista configurable). */
		unfit: integer("unfit", { mode: "boolean" }).notNull().default(false),
		checkedBy: text("checked_by")
			.notNull()
			.references(() => users.id),
		capturedAt: text("captured_at").notNull(),
		receivedAt: text("received_at").notNull(),
		...timestamps,
	},
	(t) => [
		index("equipment_checks_wo_idx").on(t.workOrderId),
		index("equipment_checks_asset_idx").on(t.assetId, t.capturedAt),
	],
);

/** Aceptación de una no conformidad por Coordinación, con justificación (§3 y ADR 0022). */
export const nonconformityAcceptances = sqliteTable(
	"nonconformity_acceptances",
	{
		id: id(),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		acceptedBy: text("accepted_by")
			.notNull()
			.references(() => users.id),
		justification: text("justification").notNull(),
		acceptedAt: text("accepted_at").notNull(),
		...timestamps,
	},
	(t) => [index("nonconformity_wo_idx").on(t.workOrderId)],
);

/**
 * Respuestas ya entregadas a mutaciones con `Idempotency-Key` (§8): si el teléfono
 * reintenta, recibe la misma respuesta sin repetir el cambio.
 */
export const idempotencyKeys = sqliteTable(
	"idempotency_keys",
	{
		userId: text("user_id").notNull(),
		key: text("key").notNull(),
		route: text("route").notNull(),
		status: integer("status").notNull(),
		responseJson: text("response_json").notNull(),
		createdAt: text("created_at").notNull(),
	},
	(t) => [
		uniqueIndex("idempotency_user_key_uq").on(t.userId, t.key),
		index("idempotency_created_idx").on(t.createdAt),
	],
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

/**
 * Consecutivos con nombre, p. ej. `work_order:2026` para los códigos DES-2026-000123.
 * Se reservan con un solo `UPSERT … RETURNING`, atómico en D1.
 */
export const sequences = sqliteTable("sequences", {
	name: text("name").primaryKey(),
	value: integer("value").notNull().default(0),
});
