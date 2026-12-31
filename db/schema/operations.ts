import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { assets, checkpoints, luminometers, sites, swabLots, thresholdSets } from "./catalog.ts";
import { id, timestamps } from "./common.ts";
import { crews, users } from "./people.ts";

const STATUSES = ["scheduled", "done", "closed", "cancelled"] as const;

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
		/** Ciclo al que pertenece (ADR 0046). Las órdenes puntuales y las anteriores no tienen. */
		cycleId: text("cycle_id"),
		attempt: integer("attempt").notNull().default(1),
		reworkCount: integer("rework_count").notNull().default(0),
		/** Intentos extra autorizados por Coordinación desde ESCALADA. */
		extraAttempts: integer("extra_attempts").notNull().default(0),
		versionsSnapshotJson: text("versions_snapshot_json").notNull(),
		closedAt: text("closed_at"),
		/** Cuándo se realizó la desincrustación y quién la marcó (ADR 0028). */
		doneAt: text("done_at"),
		doneBy: text("done_by").references(() => users.id),
		notes: text("notes"),
		/**
		 * Motivo de cancelación. `batch_undone` marca las OD de un lote deshecho (ADR 0020) y
		 * `carried_over`, las que no se realizaron antes de cerrar su ciclo (ADR 0046).
		 */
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
		index("work_orders_date_idx").on(t.scheduledDate),
		index("work_orders_cycle_idx").on(t.cycleId),
		index("work_orders_done_at_idx")
			.on(t.doneAt)
			.where(sql`done_at IS NOT NULL`),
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

export const BATCH_SOURCES = ["plan", "monthly", "import", "bulk_edit", "cycle"] as const;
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

/**
 * Ciclo de programación (ADR 0046): todas las áreas de la sede abren y cierran juntas. Dentro
 * del ciclo no hay día asignado. `cancelled_at` se llena al deshacer su lote.
 */
export const cycles = sqliteTable(
	"cycles",
	{
		id: id(),
		siteId: text("site_id")
			.notNull()
			.references(() => sites.id),
		startsOn: text("starts_on").notNull(),
		endsOn: text("ends_on").notNull(),
		batchId: text("batch_id")
			.notNull()
			.references(() => scheduleBatches.id),
		cancelledAt: text("cancelled_at"),
		...timestamps,
	},
	(t) => [
		uniqueIndex("cycles_site_start_uq")
			.on(t.siteId, t.startsOn)
			.where(sql`cancelled_at IS NULL`),
	],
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

/**
 * Entrega de una OD al servicio (ADR 0023): firmada o rechazada. Solo inserción.
 * `payload_json` es el JSON canónico firmado; `payload_sha256` su hash.
 */
export const handovers = sqliteTable(
	"handovers",
	{
		id: id(),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		attempt: integer("attempt").notNull(),
		outcome: text("outcome", { enum: ["signed", "rejected"] }).notNull(),
		presentedBy: text("presented_by")
			.notNull()
			.references(() => users.id),
		receiverKind: text("receiver_kind", { enum: ["user", "external"] }),
		receiverUserId: text("receiver_user_id").references(() => users.id),
		receiverName: text("receiver_name"),
		receiverDocumentType: text("receiver_document_type"),
		receiverDocumentNumber: text("receiver_document_number"),
		receiverJobTitle: text("receiver_job_title"),
		receiverUnit: text("receiver_unit"),
		rejectionReason: text("rejection_reason"),
		signatureSvgKey: text("signature_svg_key"),
		signaturePngKey: text("signature_png_key"),
		signatureSha256: text("signature_sha256"),
		payloadJson: text("payload_json"),
		payloadSha256: text("payload_sha256"),
		policyVersion: integer("policy_version"),
		ip: text("ip"),
		userAgent: text("user_agent"),
		geoJson: text("geo_json"),
		/** Hora del servidor. */
		signedAt: text("signed_at").notNull(),
		...timestamps,
	},
	(t) => [index("handovers_wo_idx").on(t.workOrderId, t.signedAt)],
);

/** Acta en PDF de una entrega firmada y su código de verificación pública (ADR 0023). */
export const handoverCertificates = sqliteTable(
	"handover_certificates",
	{
		id: id(),
		handoverId: text("handover_id")
			.notNull()
			.references(() => handovers.id),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		verificationCode: text("verification_code").notNull(),
		status: text("status", { enum: ["pending", "ready"] })
			.notNull()
			.default("pending"),
		pdfKey: text("pdf_key"),
		pdfSha256: text("pdf_sha256"),
		attempts: integer("attempts").notNull().default(0),
		lastError: text("last_error"),
		generatedAt: text("generated_at"),
		...timestamps,
	},
	(t) => [
		uniqueIndex("handover_certificates_code_uq").on(t.verificationCode),
		uniqueIndex("handover_certificates_handover_uq").on(t.handoverId),
		index("handover_certificates_wo_idx").on(t.workOrderId),
	],
);

/** Adenda sobre una OD cerrada: la corrección no cambia el acta ni su hash (§3, ADR 0023). */
export const addenda = sqliteTable(
	"addenda",
	{
		id: id(),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		reason: text("reason").notNull(),
		body: text("body").notNull(),
		signedBy: text("signed_by")
			.notNull()
			.references(() => users.id),
		signedAt: text("signed_at").notNull(),
		...timestamps,
	},
	(t) => [index("addenda_wo_idx").on(t.workOrderId, t.signedAt)],
);

/** Política interna de firma electrónica, versionada (§4.6). Solo inserción. */
export const signaturePolicies = sqliteTable(
	"signature_policies",
	{
		id: id(),
		version: integer("version").notNull(),
		title: text("title").notNull(),
		body: text("body").notNull(),
		acceptanceText: text("acceptance_text").notNull(),
		isExample: integer("is_example", { mode: "boolean" }).notNull().default(false),
		publishedBy: text("published_by").references(() => users.id),
		publishedAt: text("published_at").notNull(),
		...timestamps,
	},
	(t) => [uniqueIndex("signature_policies_version_uq").on(t.version)],
);

/** Día y servicio cuyos agregados deben recalcularse (ADR 0024). Lo llenan triggers de SQLite. */
export const kpiDirty = sqliteTable(
	"kpi_dirty",
	{
		date: text("date").notNull(),
		unitId: text("unit_id").notNull(),
		markedAt: text("marked_at").notNull(),
		/** Lote del recálculo que lo tomó; se limpia si se vuelve a marcar durante el recálculo. */
		claim: text("claim"),
	},
	(t) => [uniqueIndex("kpi_dirty_uq").on(t.date, t.unitId)],
);

/** Notificación en la aplicación (§4.8). Una por usuario, tipo y entidad. */
export const notifications = sqliteTable(
	"notifications",
	{
		id: id(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id),
		kind: text("kind").notNull(),
		entityId: text("entity_id").notNull(),
		title: text("title").notNull(),
		body: text("body").notNull(),
		link: text("link"),
		readAt: text("read_at"),
		...timestamps,
	},
	(t) => [
		uniqueIndex("notifications_user_kind_entity_uq").on(t.userId, t.kind, t.entityId),
		index("notifications_user_created_idx").on(t.userId, t.createdAt),
	],
);

/** Tipos de notificación que cada usuario decide no recibir. */
export const notificationPreferences = sqliteTable(
	"notification_preferences",
	{
		userId: text("user_id")
			.notNull()
			.references(() => users.id),
		kind: text("kind").notNull(),
		enabled: integer("enabled", { mode: "boolean" }).notNull(),
		updatedAt: text("updated_at").notNull(),
	},
	(t) => [uniqueIndex("notification_preferences_uq").on(t.userId, t.kind)],
);

/** Acciones de mejora del informe mensual al Comité de Infecciones. Solo inserción. */
export const reportNotes = sqliteTable(
	"report_notes",
	{
		id: id(),
		period: text("period").notNull(),
		siteId: text("site_id"),
		body: text("body").notNull(),
		authorId: text("author_id")
			.notNull()
			.references(() => users.id),
		...timestamps,
	},
	(t) => [index("report_notes_period_idx").on(t.period, t.createdAt)],
);

// ── Ronda de actividades de desincrustación (ADR 0029) ─────────────────────

/** Formato «Ronda actividades desincrustación»: uno por OD. */
export const rounds = sqliteTable(
	"rounds",
	{
		id: id(),
		workOrderId: text("work_order_id")
			.notNull()
			.references(() => workOrders.id),
		roundDate: text("round_date").notNull(),
		startTime: text("start_time"),
		endTime: text("end_time"),
		specificLocation: text("specific_location").notNull(),
		otherNotes: text("other_notes"),
		/** ¿Los equipos con batería quedan conectados? `null` = sin responder. */
		batteryConnected: integer("battery_connected", { mode: "boolean" }),
		batteryReason: text("battery_reason"),
		filledBy: text("filled_by")
			.notNull()
			.references(() => users.id),
		capturedAt: text("captured_at").notNull(),
		receivedAt: text("received_at").notNull(),
		...timestamps,
	},
	(t) => [uniqueIndex("rounds_work_order_uq").on(t.workOrderId)],
);

export const roundEquipment = sqliteTable(
	"round_equipment",
	{
		id: id(),
		roundId: text("round_id")
			.notNull()
			.references(() => rounds.id),
		sortOrder: integer("sort_order").notNull(),
		name: text("name").notNull(),
		serial: text("serial"),
		physicalState: text("physical_state", { enum: ["ok", "fail", "na"] }),
		functionalState: text("functional_state", { enum: ["ok", "fail", "na"] }),
		reportNumber: text("report_number"),
		notes: text("notes"),
	},
	(t) => [index("round_equipment_round_idx").on(t.roundId, t.sortOrder)],
);

export const roundReadings = sqliteTable(
	"round_readings",
	{
		id: id(),
		roundId: text("round_id")
			.notNull()
			.references(() => rounds.id),
		sortOrder: integer("sort_order").notNull(),
		surface: text("surface").notNull(),
		rlu: integer("rlu").notNull(),
		meets: integer("meets", { mode: "boolean" }).notNull(),
		/** Segunda medición de una superficie que no cumplió. */
		retestRlu: integer("retest_rlu"),
		retestMeets: integer("retest_meets", { mode: "boolean" }),
		/** Tercera medición, si la segunda tampoco cumplió. */
		thirdRlu: integer("third_rlu"),
		thirdMeets: integer("third_meets", { mode: "boolean" }),
		notes: text("notes"),
	},
	(t) => [index("round_readings_round_idx").on(t.roundId, t.sortOrder)],
);

/**
 * Firmas registradas de los biomédicos (ADR 0048). Quien entrega y quien revisa eligen su nombre;
 * la firma se copia a la ronda, así que cambiarla aquí no toca lo ya firmado.
 */
export const signers = sqliteTable("signers", {
	id: id(),
	fullName: text("full_name").notNull(),
	jobTitle: text("job_title"),
	signatureSvg: text("signature_svg").notNull(),
	/** Puede firmar en «Revisado por» (ADR 0052). */
	canReview: integer("can_review", { mode: "boolean" }).notNull().default(false),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

/** Firmas digitales de la ronda: entrega, recibe y revisa. */
export const roundSignatures = sqliteTable(
	"round_signatures",
	{
		id: id(),
		roundId: text("round_id")
			.notNull()
			.references(() => rounds.id),
		role: text("role", { enum: ["delivered", "received", "reviewed"] }).notNull(),
		fullName: text("full_name").notNull(),
		jobTitle: text("job_title"),
		document: text("document"),
		signatureSvg: text("signature_svg").notNull(),
		/** Firma registrada que se eligió de la lista; `null` si se firmó a mano. */
		signerId: text("signer_id").references(() => signers.id),
		/** SHA-256 del contenido de la ronda al firmar. */
		contentSha256: text("content_sha256").notNull(),
		policyId: text("policy_id").references(() => signaturePolicies.id),
		/** Sesión en la que se firmó. */
		capturedBy: text("captured_by")
			.notNull()
			.references(() => users.id),
		signedAt: text("signed_at").notNull(),
		receivedAt: text("received_at").notNull(),
		/** Una firma no se borra: se anula con motivo para corregir la ronda antes del cierre. */
		voidedAt: text("voided_at"),
		voidedBy: text("voided_by").references(() => users.id),
		voidReason: text("void_reason"),
		...timestamps,
	},
	(t) => [
		uniqueIndex("round_signatures_role_uq")
			.on(t.roundId, t.role)
			.where(sql`voided_at IS NULL`),
	],
);

/** Visitas anteriores a la aplicación (cronograma histórico): ordenan el primer ciclo. */
export const visitHistory = sqliteTable(
	"visit_history",
	{
		assetId: text("asset_id")
			.notNull()
			.references(() => assets.id),
		date: text("date").notNull(),
		source: text("source").notNull(),
	},
	(t) => [uniqueIndex("visit_history_uq").on(t.assetId, t.date)],
);

/**
 * Parámetros de cada área: si entra sola al ciclo y su duración (ADR 0046). Frecuencia, semana,
 * día y grupo (ADR 0033) ya no se usan; las columnas se conservan.
 */
export const scheduleRules = sqliteTable("schedule_rules", {
	assetId: text("asset_id")
		.primaryKey()
		.references(() => assets.id),
	included: integer("included", { mode: "boolean" }).notNull().default(true),
	everyMonths: integer("every_months").notNull().default(1),
	preferredWeek: integer("preferred_week"),
	preferredWeekday: integer("preferred_weekday"),
	ownMinutes: integer("own_minutes"),
	groupName: text("group_name"),
	updatedAt: text("updated_at").notNull(),
	updatedBy: text("updated_by").references(() => users.id),
});
