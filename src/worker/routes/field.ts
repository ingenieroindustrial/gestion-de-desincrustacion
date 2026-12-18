import { type Context, Hono } from "hono";
import { tokenFromQr } from "../../shared/asset-qr.ts";
import {
	type Band,
	evaluateAttempt,
	evaluateReading,
	type SurfaceCategory,
} from "../../shared/bands/evaluate.ts";
import {
	checkCapturedAt,
	equipmentEntryErrors,
	isBlockingState,
} from "../../shared/field/records.ts";
import {
	atpSubmissionSchema,
	type EquipmentEntry,
	isSha256Hex,
	PHOTO_CONTENT_TYPES,
	PHOTO_KINDS,
	PHOTO_MAX_BYTES,
	type PhotoKind,
	photoKey,
	registerExecutionSchema,
	reportIssueSchema,
	reverifySchema,
	reworkDoneSchema,
} from "../../shared/field/schemas.ts";
import type { FieldSettings } from "../../shared/field/settings.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { addDays } from "../../shared/schemas/work-orders.ts";
import { transition, type WorkOrderEvent } from "../../shared/work-order/state-machine.ts";
import type { WorkOrderStatus } from "../../shared/work-order/states.ts";
import { audit } from "../audit.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv, CurrentUser } from "../env.ts";
import { loadFieldSettings } from "../field-settings.ts";
import { idempotent } from "../http/idempotency.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { matchesImageType } from "../security/image.ts";

type C = Context<AppEnv>;
type D1 = D1Database;

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/** Fecha de hoy en Bogotá (AAAA-MM-DD): el turno se organiza en hora local (§5.8). */
export function todayInBogota(now = new Date()): string {
	return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(now);
}

/** Estados en los que la OD espera algo en campo o en Coordinación (ADR 0022). */
const OPEN_STATUSES: WorkOrderStatus[] = [
	"scheduled",
	"assigned",
	"pending_atp",
	"rework",
	"escalated",
	"unfit",
	"pending_handover",
];
/** Días hacia atrás que Mi turno sigue mostrando una OD abierta (vencida). */
const CARRY_OVER_DAYS = 7;

/** Orden en que se trabaja el turno: lo que espera a Biomédica primero. */
const ACTION_ORDER: Partial<Record<WorkOrderStatus, number>> = {
	rework: 0,
	pending_atp: 1,
	unfit: 2,
	assigned: 3,
	scheduled: 3,
	escalated: 4,
	pending_handover: 5,
};

interface Snapshot {
	checkpointTemplateVersionId: string;
	maxReworkAttempts: number;
	luminometerModel: string;
}

interface OrderRow {
	id: string;
	code: string;
	status: WorkOrderStatus;
	kind: string;
	priority: number;
	scheduledDate: string;
	windowStart: string;
	windowEnd: string;
	attempt: number;
	reworkCount: number;
	extraAttempts: number;
	versionsSnapshotJson: string;
	assetId: string;
	assetCode: string;
	assetName: string;
	assetClass: "room" | "equipment";
	qrToken: string;
	typeName: string;
	unitId: string;
	unit: string;
	floor: string;
	siteId: string;
	site: string;
}

// ── Alcance ────────────────────────────────────────────────────────────────

interface Scope {
	all: boolean;
	sites: string[];
	units: string[];
}

/** Sedes y servicios del rol Biomédica; un rol sin alcance cubre todo (§2). */
function biomedScope(user: CurrentUser): Scope {
	const grants = user.roles.filter((g) => g.role === "biomedical");
	if (grants.some((g) => g.siteId === null && g.unitId === null))
		return { all: true, sites: [], units: [] };
	return {
		all: false,
		sites: grants.flatMap((g) => (g.siteId && !g.unitId ? [g.siteId] : [])),
		units: grants.flatMap((g) => (g.unitId ? [g.unitId] : [])),
	};
}

function scopeSql(scope: Scope): { sql: string; binds: string[] } {
	if (scope.all) return { sql: "1 = 1", binds: [] };
	const parts: string[] = [];
	if (scope.sites.length) parts.push(`f.site_id IN (${scope.sites.map(() => "?").join(",")})`);
	if (scope.units.length) parts.push(`a.unit_id IN (${scope.units.map(() => "?").join(",")})`);
	return parts.length
		? { sql: `(${parts.join(" OR ")})`, binds: [...scope.sites, ...scope.units] }
		: { sql: "1 = 0", binds: [] };
}

const inScope = (scope: Scope, siteId: string, unitId: string) =>
	scope.all || scope.sites.includes(siteId) || scope.units.includes(unitId);

const ORDER_SELECT = `SELECT wo.id, wo.code, wo.status, wo.kind, wo.priority,
	wo.scheduled_date AS scheduledDate, wo.window_start AS windowStart, wo.window_end AS windowEnd,
	wo.attempt, wo.rework_count AS reworkCount, wo.extra_attempts AS extraAttempts,
	wo.versions_snapshot_json AS versionsSnapshotJson,
	a.id AS assetId, a.code AS assetCode, a.name AS assetName, a.class AS assetClass, a.qr_token AS qrToken,
	t.name AS typeName, a.unit_id AS unitId, u.name AS unit, f.name AS floor, f.site_id AS siteId, s.name AS site
	FROM work_orders wo
	JOIN assets a ON a.id = wo.asset_id
	JOIN asset_types t ON t.id = a.asset_type_id
	JOIN units u ON u.id = a.unit_id
	JOIN floors f ON f.id = u.floor_id
	JOIN sites s ON s.id = f.site_id`;

async function loadOrder(c: C, id: string) {
	const row = await c.env.DB.prepare(`${ORDER_SELECT} WHERE wo.id = ? AND wo.staged = 0`)
		.bind(id)
		.first<OrderRow>();
	if (!row) throw new ApiError(404, "not_found", "Orden no encontrada");
	if (!inScope(biomedScope(c.get("user")), row.siteId, row.unitId)) {
		throw new ApiError(
			403,
			"out_of_scope",
			"La orden está fuera de su alcance",
			"Pida al Administrador que le asigne esta sede o servicio.",
		);
	}
	return { ...row, snapshot: JSON.parse(row.versionsSnapshotJson) as Snapshot };
}
type LoadedOrder = Awaited<ReturnType<typeof loadOrder>>;

function conflict(title: string, message: string, code = "invalid_transition"): never {
	throw new ApiError(409, code, title, message);
}

function invalid(errors: Record<string, string[]>): never {
	throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, errors);
}

/** Aplica la máquina de estados compartida; el servidor es la autoridad. */
function apply(
	order: LoadedOrder,
	event: WorkOrderEvent,
	hasUnfitEquipment: boolean,
	title: string,
) {
	const result = transition(order.status, event, {
		hasUnfitEquipment,
		reworkCount: order.reworkCount,
		maxReworkAttempts: order.snapshot.maxReworkAttempts,
		extraAttemptsAuthorized: order.extraAttempts,
	});
	if (!result.ok) conflict(title, result.message, result.code);
	return result;
}

function checkTime(
	capturedAt: string,
	receivedAt: string,
	settings: FieldSettings,
	why?: string | null,
) {
	const check = checkCapturedAt(capturedAt, receivedAt, settings.maxBackdateHours, why);
	if (!check.ok) throw new ApiError(422, check.code, "Revise la hora del registro", check.message);
}

// ── Equipos de la OD (ADR 0018) ────────────────────────────────────────────

interface EquipmentRow {
	id: string;
	code: string;
	name: string;
	serial: string | null;
	status: string;
}

/** Equipos que se registran en la OD: el equipo suelto, o los ubicados en la habitación. */
async function expectedEquipment(db: D1, order: OrderRow): Promise<EquipmentRow[]> {
	const sql =
		order.assetClass === "equipment"
			? "SELECT id, code, name, serial, status FROM assets WHERE id = ?"
			: `SELECT id, code, name, serial, status FROM assets
				WHERE room_id = ? AND active = 1 AND status <> 'retired' ORDER BY code`;
	const { results } = await db.prepare(sql).bind(order.assetId).all<EquipmentRow>();
	return results;
}

interface CheckRow {
	assetId: string;
	code: string;
	name: string;
	stage: string;
	physicalState: string;
	functionalState: string;
	maintenanceReport: string | null;
	notes: string | null;
	unfit: number;
	capturedAt: string;
}

/** Último estado registrado de cada equipo en esta OD. */
async function latestChecks(db: D1, orderId: string): Promise<CheckRow[]> {
	const { results } = await db
		.prepare(
			`SELECT ec.asset_id AS assetId, a.code, a.name, ec.stage, ec.physical_state AS physicalState,
			ec.functional_state AS functionalState, ec.maintenance_report AS maintenanceReport, ec.notes,
			ec.unfit, ec.captured_at AS capturedAt
			FROM equipment_checks ec JOIN assets a ON a.id = ec.asset_id
			WHERE ec.work_order_id = ? ORDER BY ec.captured_at, ec.id`,
		)
		.bind(orderId)
		.all<CheckRow>();
	const latest = new Map<string, CheckRow>();
	for (const row of results) latest.set(row.assetId, row);
	return [...latest.values()].sort((a, b) => a.code.localeCompare(b.code));
}

function checkInserts(
	db: D1,
	orderId: string,
	userId: string,
	entries: EquipmentEntry[],
	stage: "execution" | "reverification",
	settings: FieldSettings,
	capturedAt: string,
	receivedAt: string,
) {
	const statements: D1PreparedStatement[] = [];
	const unfitIds: string[] = [];
	const fitIds: string[] = [];
	for (const e of entries) {
		const unfit = isBlockingState(e.functionalState, settings.blockingFunctionalStates);
		(unfit ? unfitIds : fitIds).push(e.assetId);
		statements.push(
			db
				.prepare(
					`INSERT INTO equipment_checks (id, work_order_id, asset_id, stage, physical_state, functional_state,
					maintenance_report, notes, unfit, checked_by, captured_at, received_at, created_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					uuidv7(),
					orderId,
					e.assetId,
					stage,
					e.physicalState,
					e.functionalState,
					e.maintenanceReport?.trim() || null,
					e.notes?.trim() || null,
					unfit ? 1 : 0,
					userId,
					capturedAt,
					receivedAt,
					userId,
				),
		);
	}
	// Un equipo no apto queda fuera de servicio en el catálogo hasta reverificarlo (§3).
	if (unfitIds.length)
		statements.push(
			db
				.prepare(
					`UPDATE assets SET status = 'out_of_service', updated_at = ${NOW}
					WHERE status = 'active' AND id IN (${unfitIds.map(() => "?").join(",")})`,
				)
				.bind(...unfitIds),
		);
	if (stage === "reverification" && fitIds.length)
		statements.push(
			db
				.prepare(
					`UPDATE assets SET status = 'active', updated_at = ${NOW}
					WHERE status = 'out_of_service' AND id IN (${fitIds.map(() => "?").join(",")})`,
				)
				.bind(...fitIds),
		);
	return { statements, unfitIds };
}

// ── Puntos y bandas (§4.4) ─────────────────────────────────────────────────

interface PointRow {
	id: string;
	name: string;
	category: SurfaceCategory;
}

/** Puntos que se miden en el intento actual: todos, o en reproceso solo los no conformes (§4.4). */
async function checkpointsForAttempt(
	db: D1,
	order: LoadedOrder,
	cautionCountsAsPass: boolean,
): Promise<PointRow[]> {
	const { results: all } = await db
		.prepare(
			`SELECT id, name, surface_category AS category FROM checkpoints
			WHERE template_version_id = ? ORDER BY sort_order`,
		)
		.bind(order.snapshot.checkpointTemplateVersionId)
		.all<PointRow>();
	if (order.attempt <= 1) return all;
	const { results: previous } = await db
		.prepare(
			`SELECT checkpoint_id AS checkpointId, band FROM atp_readings
			WHERE work_order_id = ? AND attempt = (
				SELECT MAX(attempt) FROM atp_readings WHERE work_order_id = ? AND attempt < ?)`,
		)
		.bind(order.id, order.id, order.attempt)
		.all<{ checkpointId: string; band: Band }>();
	const failing = new Set(
		previous
			.filter((r) => r.band === "fail" || (r.band === "caution" && !cautionCountsAsPass))
			.map((r) => r.checkpointId),
	);
	return failing.size === 0 ? all : all.filter((cp) => failing.has(cp.id));
}

interface ThresholdRow {
	id: string;
	category: SurfaceCategory;
	passMax: number;
	cautionMax: number | null;
	version: number;
	isExample: number;
}

/** Juego de umbrales vigente (versión más alta ya en vigor) por categoría para un modelo. */
async function thresholdsFor(db: D1, model: string, nowIso: string) {
	const { results } = await db
		.prepare(
			`SELECT id, surface_category AS category, pass_max AS passMax, caution_max AS cautionMax, version,
			is_example AS isExample FROM threshold_sets
			WHERE luminometer_model = ? AND effective_from <= ? ORDER BY version DESC`,
		)
		.bind(model, nowIso)
		.all<ThresholdRow>();
	const byCategory = new Map<SurfaceCategory, ThresholdRow>();
	for (const row of results) if (!byCategory.has(row.category)) byCategory.set(row.category, row);
	return byCategory;
}

async function hasUnfitEquipment(db: D1, orderId: string) {
	return (await latestChecks(db, orderId)).some((r) => r.unfit === 1);
}

// ── Fotos ──────────────────────────────────────────────────────────────────

async function photoCount(db: D1, orderId: string) {
	const row = await db
		.prepare("SELECT COUNT(*) AS n FROM evidence_photos WHERE work_order_id = ?")
		.bind(orderId)
		.first<{ n: number }>();
	return row?.n ?? 0;
}

// ── Rutas ──────────────────────────────────────────────────────────────────

/** Registro de campo del responsable de Biomédica (ADR 0022). */
export const fieldRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole("biomedical"))
	.get("/shift", async (c) => {
		const today = todayInBogota();
		const scope = scopeSql(biomedScope(c.get("user")));
		const statuses = OPEN_STATUSES.map(() => "?").join(",");
		const { results } = await c.env.DB.prepare(
			`SELECT wo.id, wo.code, wo.status, wo.priority, wo.kind, wo.scheduled_date AS scheduledDate,
			wo.window_start AS windowStart, wo.window_end AS windowEnd, wo.attempt,
			wo.rework_count AS reworkCount, wo.extra_attempts AS extraAttempts,
			wo.versions_snapshot_json AS versionsSnapshotJson, a.id AS assetId, a.code AS assetCode, a.name AS assetName,
			a.class AS assetClass, a.qr_token AS qrToken, u.name AS unit, f.name AS floor,
			f.level AS floorLevel, s.name AS site
			FROM work_orders wo
			JOIN assets a ON a.id = wo.asset_id
			JOIN units u ON u.id = a.unit_id
			JOIN floors f ON f.id = u.floor_id
			JOIN sites s ON s.id = f.site_id
			WHERE wo.staged = 0 AND wo.status IN (${statuses})
			AND wo.scheduled_date BETWEEN ? AND ? AND ${scope.sql}
			LIMIT 400`,
		)
			.bind(...OPEN_STATUSES, addDays(today, -CARRY_OVER_DAYS), today, ...scope.binds)
			.all<{
				id: string;
				code: string;
				status: WorkOrderStatus;
				priority: number;
				kind: string;
				scheduledDate: string;
				windowStart: string;
				windowEnd: string;
				attempt: number;
				reworkCount: number;
				extraAttempts: number;
				versionsSnapshotJson: string;
				assetId: string;
				assetCode: string;
				assetName: string;
				assetClass: "room" | "equipment";
				qrToken: string;
				unit: string;
				floor: string;
				floorLevel: number;
				site: string;
			}>();
		// Lo de días anteriores solo sigue si aún espera algo; lo no iniciado de antes queda vencido.
		const rows = results.sort(
			(a, b) =>
				(ACTION_ORDER[a.status] ?? 9) - (ACTION_ORDER[b.status] ?? 9) ||
				a.priority - b.priority ||
				a.floorLevel - b.floorLevel ||
				a.windowStart.localeCompare(b.windowStart),
		);
		return c.json({
			date: today,
			orders: rows.map((r) => ({
				id: r.id,
				code: r.code,
				status: r.status,
				priority: r.priority,
				kind: r.kind,
				scheduledDate: r.scheduledDate,
				windowStart: r.windowStart,
				windowEnd: r.windowEnd,
				attempt: r.attempt,
				reworkCount: r.reworkCount,
				extraAttempts: r.extraAttempts,
				maxReworkAttempts: (JSON.parse(r.versionsSnapshotJson) as Snapshot).maxReworkAttempts,
				overdue: r.scheduledDate < today,
				asset: {
					id: r.assetId,
					code: r.assetCode,
					name: r.assetName,
					class: r.assetClass,
					qrToken: r.qrToken,
				},
				unit: r.unit,
				floor: r.floor,
				site: r.site,
			})),
		});
	})
	.get("/lookup", async (c) => {
		const qr = c.req.query("qr");
		const code = c.req.query("code")?.trim().toUpperCase();
		const token = qr ? tokenFromQr(qr) : null;
		if (!token && !code) {
			throw new ApiError(
				422,
				"validation_failed",
				"Hay datos por corregir",
				"Escanee el código QR o escriba el código del activo.",
			);
		}
		const db = c.env.DB;
		const asset = await db
			.prepare(
				`SELECT a.id, a.code, a.name, a.class, a.room_id AS roomId, a.unit_id AS unitId, f.site_id AS siteId
				FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				WHERE ${token ? "a.qr_token = ?" : "a.code = ?"} AND a.active = 1`,
			)
			.bind(token ?? code)
			.first<{
				id: string;
				code: string;
				name: string;
				class: string;
				roomId: string | null;
				unitId: string;
				siteId: string;
			}>();
		if (!asset) {
			throw new ApiError(
				404,
				"asset_not_found",
				"No se encontró el activo",
				token
					? "El código QR no corresponde a un activo activo del catálogo."
					: "Revise el código del activo, por ejemplo HAB-401 o EQ-0012.",
			);
		}
		if (!inScope(biomedScope(c.get("user")), asset.siteId, asset.unitId)) {
			throw new ApiError(403, "out_of_scope", "El activo está fuera de su alcance");
		}
		const today = todayInBogota();
		const find = (assetId: string) =>
			db
				.prepare(
					`SELECT id, code FROM work_orders WHERE asset_id = ? AND staged = 0
					AND status IN (${OPEN_STATUSES.map(() => "?").join(",")}) AND scheduled_date BETWEEN ? AND ?
					ORDER BY CASE status WHEN 'rework' THEN 0 WHEN 'pending_atp' THEN 1 WHEN 'unfit' THEN 2
						WHEN 'escalated' THEN 4 ELSE 3 END, scheduled_date DESC LIMIT 1`,
				)
				.bind(assetId, ...OPEN_STATUSES, addDays(today, -CARRY_OVER_DAYS), today)
				.first<{ id: string; code: string }>();
		let order = await find(asset.id);
		let via: string | null = null;
		// Un equipo dentro de una habitación se registra en la OD de la habitación (ADR 0018).
		if (!order && asset.roomId) {
			order = await find(asset.roomId);
			if (order) via = "room";
		}
		if (!order) {
			throw new ApiError(
				404,
				"no_open_order",
				"Este activo no tiene órdenes pendientes",
				`${asset.name} (${asset.code}) no tiene órdenes abiertas para hoy ni de los últimos ${CARRY_OVER_DAYS} días.`,
			);
		}
		return c.json({
			orderId: order.id,
			code: order.code,
			via,
			asset: { code: asset.code, name: asset.name },
		});
	})
	.get("/orders/:id", async (c) => {
		const db = c.env.DB;
		const order = await loadOrder(c, c.req.param("id"));
		const settings = await loadFieldSettings(db);
		const nowIso = new Date().toISOString();
		const [points, thresholds, expected, checks] = await Promise.all([
			checkpointsForAttempt(db, order, settings.cautionCountsAsPass),
			thresholdsFor(db, order.snapshot.luminometerModel, nowIso),
			expectedEquipment(db, order),
			latestChecks(db, order.id),
		]);

		// Mini serie histórica: últimas lecturas de cada punto en este mismo activo (§4.4).
		const history = points.length
			? (
					await db
						.prepare(
							`SELECT r.checkpoint_id AS checkpointId, r.rlu FROM atp_readings r
							JOIN work_orders wo ON wo.id = r.work_order_id
							WHERE wo.asset_id = ? AND r.checkpoint_id IN (${points.map(() => "?").join(",")})
							ORDER BY r.measured_at DESC LIMIT ?`,
						)
						.bind(order.assetId, ...points.map((p) => p.id), points.length * 8)
						.all<{ checkpointId: string; rlu: number }>()
				).results
			: [];

		const [lums, lots, execution, issue, photos, acceptance, rejection] = await Promise.all([
			db
				.prepare(
					`SELECT id, serial, model, verification_due_at AS verificationDueAt FROM luminometers
					WHERE active = 1 AND model = ? ORDER BY serial`,
				)
				.bind(order.snapshot.luminometerModel)
				.all<{ id: string; serial: string; model: string; verificationDueAt: string | null }>(),
			db
				.prepare(
					"SELECT id, lot, expires_at AS expiresAt FROM swab_lots WHERE expires_at >= ? ORDER BY expires_at",
				)
				.bind(nowIso)
				.all<{ id: string; lot: string; expiresAt: string }>(),
			db
				.prepare(
					`SELECT e.captured_at AS capturedAt, e.notes, e.scan_method AS scanMethod, us.full_name AS executedBy
					FROM executions e JOIN users us ON us.id = e.executed_by
					WHERE e.work_order_id = ? ORDER BY e.attempt LIMIT 1`,
				)
				.bind(order.id)
				.first<{
					capturedAt: string;
					notes: string | null;
					scanMethod: string | null;
					executedBy: string;
				}>(),
			order.status === "not_executed"
				? db
						.prepare(
							`SELECT reason_label AS reason, detail, suggested_date AS suggestedDate, captured_at AS capturedAt
							FROM issues WHERE work_order_id = ? ORDER BY captured_at DESC LIMIT 1`,
						)
						.bind(order.id)
						.first<{
							reason: string;
							detail: string | null;
							suggestedDate: string;
							capturedAt: string;
						}>()
				: null,
			db
				.prepare(
					`SELECT id, kind, attempt, captured_at AS capturedAt FROM evidence_photos
					WHERE work_order_id = ? ORDER BY captured_at`,
				)
				.bind(order.id)
				.all<{ id: string; kind: PhotoKind; attempt: number; capturedAt: string }>(),
			db
				.prepare(
					`SELECT n.justification, n.accepted_at AS acceptedAt, us.full_name AS acceptedBy
					FROM nonconformity_acceptances n JOIN users us ON us.id = n.accepted_by
					WHERE n.work_order_id = ? ORDER BY n.accepted_at DESC LIMIT 1`,
				)
				.bind(order.id)
				.first<{ justification: string; acceptedAt: string; acceptedBy: string }>(),
			// Rechazo del receptor que abrió este intento (ADR 0023): se relimpia y se mide todo.
			order.status === "rework"
				? db
						.prepare(
							`SELECT rejection_reason AS reason, receiver_name AS receiverName, signed_at AS rejectedAt
							FROM handovers WHERE work_order_id = ? AND outcome = 'rejected' AND attempt = ?
							ORDER BY signed_at DESC LIMIT 1`,
						)
						.bind(order.id, order.attempt - 1)
						.first<{ reason: string; receiverName: string | null; rejectedAt: string }>()
				: null,
		]);

		return c.json({
			order: {
				id: order.id,
				code: order.code,
				status: order.status,
				kind: order.kind,
				scheduledDate: order.scheduledDate,
				attempt: order.attempt,
				reworkCount: order.reworkCount,
				extraAttempts: order.extraAttempts,
				maxReworkAttempts: order.snapshot.maxReworkAttempts,
				windowStart: order.windowStart,
				windowEnd: order.windowEnd,
			},
			asset: {
				id: order.assetId,
				code: order.assetCode,
				name: order.assetName,
				class: order.assetClass,
				qrToken: order.qrToken,
				typeName: order.typeName,
				unit: order.unit,
				floor: order.floor,
				site: order.site,
			},
			equipment: expected.map((e) => ({
				id: e.id,
				code: e.code,
				name: e.name,
				serial: e.serial,
				outOfService: e.status === "out_of_service",
			})),
			checks: checks.map((r) => ({ ...r, unfit: r.unfit === 1 })),
			execution: execution ?? null,
			issue: issue ?? null,
			acceptance: acceptance ?? null,
			rejection: rejection ?? null,
			photos: photos.results,
			luminometerModel: order.snapshot.luminometerModel,
			checkpoints: points.map((p) => {
				const set = thresholds.get(p.category);
				return {
					id: p.id,
					name: p.name,
					category: p.category,
					thresholds: set
						? {
								id: set.id,
								passMax: set.passMax,
								cautionMax: set.cautionMax,
								version: set.version,
								isExample: set.isExample === 1,
							}
						: null,
					history: history
						.filter((h) => h.checkpointId === p.id)
						.slice(0, 7)
						.reverse()
						.map((h) => h.rlu),
				};
			}),
			luminometers: lums.results.map((l) => ({
				...l,
				verificationOverdue: l.verificationDueAt !== null && l.verificationDueAt < nowIso,
			})),
			swabLots: lots.results,
			settings: {
				physicalStates: settings.physicalStates,
				functionalStates: settings.functionalStates,
				blockingFunctionalStates: settings.blockingFunctionalStates,
				issueReasons: settings.issueReasons,
				photosRequired: settings.photosRequired,
				photosMaxPerOrder: settings.photosMaxPerOrder,
				maxBackdateHours: settings.maxBackdateHours,
				cautionCountsAsPass: settings.cautionCountsAsPass,
			},
		});
	})
	.post("/orders/:id/execution", idempotent, async (c) => {
		const body = await readJson(c, registerExecutionSchema);
		const db = c.env.DB;
		const user = c.get("user");
		const order = await loadOrder(c, c.req.param("id"));
		const settings = await loadFieldSettings(db);
		const receivedAt = new Date().toISOString();
		checkTime(body.capturedAt, receivedAt, settings, body.lateJustification);
		if (body.method === "qr" && !body.qrToken)
			invalid({ qrToken: ["Escanee el código QR del activo."] });
		const scanned = body.method === "qr" ? tokenFromQr(body.qrToken ?? "") : null;
		const matches = body.method === "code" || scanned === order.qrToken.toLowerCase();
		const expected = await expectedEquipment(db, order);
		const errors = equipmentEntryErrors(
			expected.map((e) => e.id),
			body.equipment,
			settings,
		);
		if (Object.keys(errors).length) invalid(errors);
		const result = apply(
			order,
			{ type: "register_execution", scannedAssetMatches: matches },
			false,
			"No se puede registrar la ejecución",
		);
		const { statements, unfitIds } = checkInserts(
			db,
			order.id,
			user.id,
			body.equipment,
			"execution",
			settings,
			body.capturedAt,
			receivedAt,
		);
		await db.batch([
			db
				.prepare(
					`UPDATE work_orders SET status = ?, updated_at = ${NOW} WHERE id = ? AND status = ?`,
				)
				.bind(result.to, order.id, order.status),
			db
				.prepare(
					`INSERT INTO executions (id, work_order_id, attempt, started_at, finished_at, executed_by, notes,
					scan_method, late_justification, captured_at, received_at, created_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					uuidv7(),
					order.id,
					order.attempt,
					body.capturedAt,
					body.capturedAt,
					user.id,
					body.notes?.trim() || null,
					body.method,
					body.lateJustification?.trim() || null,
					body.capturedAt,
					receivedAt,
					user.id,
				),
			...statements,
		]);
		await audit(c, {
			action: "work_order.register_execution",
			entity: "work_order",
			entityId: order.id,
			diff: {
				from: order.status,
				to: result.to,
				method: body.method,
				equipment: body.equipment.length,
				unfit: unfitIds.length,
			},
		});
		return c.json({ status: result.to, unfitEquipment: unfitIds.length });
	})
	.post("/orders/:id/issue", idempotent, async (c) => {
		const body = await readJson(c, reportIssueSchema);
		const db = c.env.DB;
		const user = c.get("user");
		const order = await loadOrder(c, c.req.param("id"));
		const settings = await loadFieldSettings(db);
		const receivedAt = new Date().toISOString();
		checkTime(body.capturedAt, receivedAt, settings, body.lateJustification);
		const reason = settings.issueReasons.find((r) => r.code === body.reasonCode);
		if (!reason) invalid({ reasonCode: ["Seleccione un motivo de la lista."] });
		if (body.reasonCode === "other" && !body.detail?.trim())
			invalid({ detail: ["Describa la novedad."] });
		if (body.suggestedDate < todayInBogota())
			invalid({ suggestedDate: ["La fecha sugerida no puede ser anterior a hoy."] });
		const result = apply(
			order,
			{ type: "report_issue", reasonCode: body.reasonCode },
			false,
			"No se puede registrar la novedad",
		);
		await db.batch([
			db
				.prepare(
					`UPDATE work_orders SET status = ?, updated_at = ${NOW} WHERE id = ? AND status = ?`,
				)
				.bind(result.to, order.id, order.status),
			db
				.prepare(
					`INSERT INTO issues (id, work_order_id, reason_code, reason_label, detail, suggested_date,
					reported_by, late_justification, captured_at, received_at, created_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					uuidv7(),
					order.id,
					reason.code,
					reason.label,
					body.detail?.trim() || null,
					body.suggestedDate,
					user.id,
					body.lateJustification?.trim() || null,
					body.capturedAt,
					receivedAt,
					user.id,
				),
		]);
		await audit(c, {
			action: "work_order.report_issue",
			entity: "work_order",
			entityId: order.id,
			diff: {
				from: order.status,
				to: result.to,
				reason: reason.code,
				suggestedDate: body.suggestedDate,
			},
		});
		return c.json({ status: result.to });
	})
	.post("/orders/:id/rework-done", idempotent, async (c) => {
		const body = await readJson(c, reworkDoneSchema);
		const db = c.env.DB;
		const user = c.get("user");
		const order = await loadOrder(c, c.req.param("id"));
		const settings = await loadFieldSettings(db);
		const receivedAt = new Date().toISOString();
		checkTime(body.capturedAt, receivedAt, settings, body.lateJustification);
		const result = apply(
			order,
			{ type: "finish_rework" },
			false,
			"No se puede registrar la relimpieza",
		);
		await db.batch([
			db
				.prepare(
					`UPDATE work_orders SET status = ?, updated_at = ${NOW} WHERE id = ? AND status = ?`,
				)
				.bind(result.to, order.id, order.status),
			db
				.prepare(
					`INSERT INTO executions (id, work_order_id, attempt, started_at, finished_at, executed_by, notes,
					late_justification, captured_at, received_at, created_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					uuidv7(),
					order.id,
					order.attempt,
					body.capturedAt,
					body.capturedAt,
					user.id,
					body.notes?.trim() || null,
					body.lateJustification?.trim() || null,
					body.capturedAt,
					receivedAt,
					user.id,
				),
		]);
		await audit(c, {
			action: "work_order.finish_rework",
			entity: "work_order",
			entityId: order.id,
			diff: { from: order.status, to: result.to, attempt: order.attempt },
		});
		return c.json({ status: result.to });
	})
	.post("/orders/:id/atp", idempotent, async (c) => {
		const body = await readJson(c, atpSubmissionSchema);
		const db = c.env.DB;
		const user = c.get("user");
		const order = await loadOrder(c, c.req.param("id"));
		if (order.status !== "pending_atp") {
			conflict(
				"La orden no está pendiente de luminometría",
				"Actualice Mi turno para ver su estado actual.",
			);
		}
		const settings = await loadFieldSettings(db);
		const nowIso = new Date().toISOString();
		const earliest = body.readings.map((r) => r.capturedAt).sort()[0] as string;
		checkTime(earliest, nowIso, settings, body.lateJustification);

		const expected = await checkpointsForAttempt(db, order, settings.cautionCountsAsPass);
		const expectedIds = new Set(expected.map((p) => p.id));
		const sent = new Set(body.readings.map((r) => r.checkpointId));
		if (
			sent.size !== body.readings.length ||
			sent.size !== expectedIds.size ||
			[...sent].some((id) => !expectedIds.has(id))
		) {
			throw new ApiError(
				422,
				"checkpoints_mismatch",
				"Faltan puntos por medir",
				"Registre una lectura por cada punto de control de este intento.",
			);
		}
		const existing = await db
			.prepare("SELECT 1 AS x FROM atp_readings WHERE work_order_id = ? AND attempt = ? LIMIT 1")
			.bind(order.id, order.attempt)
			.first();
		if (existing)
			conflict(
				"Este intento ya tiene lecturas",
				"Actualice la orden para ver el resultado.",
				"already_recorded",
			);

		const luminometer = await db
			.prepare(
				"SELECT id, model, active, verification_due_at AS dueAt FROM luminometers WHERE id = ?",
			)
			.bind(body.luminometerId)
			.first<{ id: string; model: string; active: number; dueAt: string | null }>();
		if (
			!luminometer ||
			luminometer.active !== 1 ||
			luminometer.model !== order.snapshot.luminometerModel
		) {
			invalid({
				luminometerId: [
					`Use un luminómetro ${order.snapshot.luminometerModel}: los RLU no son comparables entre marcas.`,
				],
			});
		}
		if (luminometer.dueAt && luminometer.dueAt < nowIso) {
			invalid({
				luminometerId: [
					"La verificación de este luminómetro está vencida. Use otro o pida su verificación.",
				],
			});
		}
		const lot = await db
			.prepare("SELECT id, expires_at AS expiresAt FROM swab_lots WHERE id = ?")
			.bind(body.swabLotId)
			.first<{ id: string; expiresAt: string }>();
		if (!lot || lot.expiresAt < nowIso) {
			invalid({ swabLotId: ["El lote de hisopos está vencido o no existe. Use un lote vigente."] });
		}

		const thresholds = await thresholdsFor(db, order.snapshot.luminometerModel, nowIso);
		const categoryById = new Map(expected.map((p) => [p.id, p.category]));
		const evaluated = body.readings.map((r) => {
			const set = thresholds.get(categoryById.get(r.checkpointId) as SurfaceCategory);
			if (!set)
				throw new ApiError(
					422,
					"thresholds_missing",
					"No hay bandas configuradas",
					"Calidad debe configurar las bandas de este modelo y categoría.",
				);
			return { ...r, band: evaluateReading(r.rlu, set) as Band, thresholdSetId: set.id };
		});
		const attempt = evaluateAttempt(evaluated, {
			cautionCountsAsPass: settings.cautionCountsAsPass,
		});
		const result = apply(
			order,
			{ type: "record_atp_result", allConforming: attempt.allConforming },
			await hasUnfitEquipment(db, order.id),
			"No se pudo registrar el resultado",
		);
		const failed = !attempt.allConforming;

		await db.batch([
			db
				.prepare(
					`UPDATE work_orders SET status = ?, rework_count = ?, attempt = ?, updated_at = ${NOW}
					WHERE id = ? AND status = 'pending_atp'`,
				)
				.bind(
					result.to,
					order.reworkCount + (failed ? 1 : 0),
					order.attempt + (failed ? 1 : 0),
					order.id,
				),
			...evaluated.map((r) =>
				db
					.prepare(
						`INSERT INTO atp_readings (id, work_order_id, attempt, checkpoint_id, rlu, band, threshold_set_id,
						luminometer_id, swab_lot_id, measured_by, measured_at, captured_at, received_at, created_by)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					)
					.bind(
						uuidv7(),
						order.id,
						order.attempt,
						r.checkpointId,
						r.rlu,
						r.band,
						r.thresholdSetId,
						luminometer.id,
						lot.id,
						user.id,
						r.capturedAt,
						r.capturedAt,
						nowIso,
						user.id,
					),
			),
		]);
		await audit(c, {
			action: result.escalated ? "work_order.escalated" : "work_order.atp_recorded",
			entity: "work_order",
			entityId: order.id,
			diff: {
				attempt: order.attempt,
				from: order.status,
				to: result.to,
				failing: attempt.failingCheckpointIds.length,
			},
		});

		return c.json({
			status: result.to,
			escalated: result.escalated === true,
			attempt: order.attempt,
			allConforming: attempt.allConforming,
			failingCheckpointIds: attempt.failingCheckpointIds,
			cautionCheckpointIds: attempt.cautionCheckpointIds,
			readings: evaluated.map(({ checkpointId, rlu, band }) => ({ checkpointId, rlu, band })),
		});
	})
	.post("/orders/:id/reverify", idempotent, async (c) => {
		const body = await readJson(c, reverifySchema);
		const db = c.env.DB;
		const user = c.get("user");
		const order = await loadOrder(c, c.req.param("id"));
		const settings = await loadFieldSettings(db);
		const receivedAt = new Date().toISOString();
		checkTime(body.capturedAt, receivedAt, settings);
		const pending = (await latestChecks(db, order.id)).filter((r) => r.unfit === 1);
		const errors = equipmentEntryErrors(
			pending.map((r) => r.assetId),
			body.equipment,
			settings,
		);
		if (Object.keys(errors).length) invalid(errors);
		const allFit = body.equipment.every(
			(e) => !isBlockingState(e.functionalState, settings.blockingFunctionalStates),
		);
		const result = apply(
			order,
			{ type: "reverify_equipment", allFit },
			!allFit,
			"No se puede reverificar",
		);
		const { statements } = checkInserts(
			db,
			order.id,
			user.id,
			body.equipment,
			"reverification",
			settings,
			body.capturedAt,
			receivedAt,
		);
		await db.batch([
			db
				.prepare(
					`UPDATE work_orders SET status = ?, updated_at = ${NOW} WHERE id = ? AND status = ?`,
				)
				.bind(result.to, order.id, order.status),
			...statements,
		]);
		await audit(c, {
			action: "work_order.reverify_equipment",
			entity: "work_order",
			entityId: order.id,
			diff: { from: order.status, to: result.to, equipment: body.equipment.length, allFit },
		});
		return c.json({ status: result.to, allFit });
	})
	.post("/orders/:id/photos", idempotent, async (c) => {
		const db = c.env.DB;
		const user = c.get("user");
		const order = await loadOrder(c, c.req.param("id"));
		const kind = c.req.query("kind") as PhotoKind | undefined;
		if (!kind || !(PHOTO_KINDS as readonly string[]).includes(kind))
			invalid({ kind: ["Indique si la foto es del antes o del después."] });
		const type = (c.req.header("content-type") ?? "").split(";")[0]?.trim() ?? "";
		if (!(PHOTO_CONTENT_TYPES as readonly string[]).includes(type)) {
			throw new ApiError(
				415,
				"unsupported_media_type",
				"Formato no admitido",
				"Envíe la foto en JPEG o WebP.",
			);
		}
		const sha256 = c.req.header("x-content-sha256")?.toLowerCase();
		if (!isSha256Hex(sha256)) invalid({ sha256: ["Falta la huella SHA-256 de la foto."] });
		const capturedAt = c.req.header("x-captured-at") ?? "";
		if (Number.isNaN(Date.parse(capturedAt)))
			invalid({ capturedAt: ["Hora de captura no válida."] });
		const settings = await loadFieldSettings(db);
		const receivedAt = new Date().toISOString();
		checkTime(
			new Date(capturedAt).toISOString(),
			receivedAt,
			settings,
			c.req.header("x-late-justification"),
		);
		if (["closed", "cancelled"].includes(order.status))
			conflict("La orden ya no admite fotos", "La orden está cerrada o cancelada.");
		if ((await photoCount(db, order.id)) >= settings.photosMaxPerOrder) {
			conflict(
				"Se alcanzó el máximo de fotos",
				`Esta orden admite hasta ${settings.photosMaxPerOrder} fotos.`,
				"photos_limit",
			);
		}
		const bytes = await c.req.arrayBuffer();
		if (bytes.byteLength === 0 || bytes.byteLength > PHOTO_MAX_BYTES) {
			throw new ApiError(
				413,
				"photo_too_large",
				"La foto es demasiado grande",
				"La aplicación reduce la foto antes de enviarla; tómela de nuevo.",
			);
		}
		if (!matchesImageType(bytes, type)) {
			throw new ApiError(
				415,
				"unsupported_media_type",
				"El archivo no es una foto válida",
				"El contenido no corresponde al formato indicado. Tome la foto de nuevo.",
			);
		}
		const id = uuidv7();
		const key = photoKey(order.id, id);
		try {
			// R2 verifica la huella: el Worker no gasta CPU calculándola (ADR 0014).
			await c.env.FILES.put(key, bytes, {
				httpMetadata: { contentType: type },
				sha256,
				customMetadata: { workOrderId: order.id, kind },
			});
		} catch {
			throw new ApiError(
				422,
				"checksum_mismatch",
				"La foto llegó incompleta",
				"La foto no coincide con su huella. Se reintentará desde el teléfono.",
			);
		}
		await db
			.prepare(
				`INSERT INTO evidence_photos (id, work_order_id, attempt, kind, r2_key, sha256, content_type, bytes,
				uploaded_by, captured_at, received_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				order.id,
				order.attempt,
				kind,
				key,
				sha256,
				type,
				bytes.byteLength,
				user.id,
				new Date(capturedAt).toISOString(),
				receivedAt,
				user.id,
			)
			.run();
		await audit(c, {
			action: "work_order.photo_added",
			entity: "work_order",
			entityId: order.id,
			diff: { photoId: id, kind, bytes: bytes.byteLength },
		});
		return c.json({ id, kind }, 201);
	})
	.get("/orders/:id/photos/:photoId", async (c) => {
		const order = await loadOrder(c, c.req.param("id"));
		const row = await c.env.DB.prepare(
			"SELECT r2_key AS key FROM evidence_photos WHERE id = ? AND work_order_id = ?",
		)
			.bind(c.req.param("photoId"), order.id)
			.first<{ key: string }>();
		const object = row ? await c.env.FILES.get(row.key) : null;
		if (!object) throw new ApiError(404, "not_found", "Foto no encontrada");
		return new Response(object.body, {
			headers: {
				"content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
				"x-content-type-options": "nosniff",
				"cache-control": "private, max-age=86400",
			},
		});
	});
