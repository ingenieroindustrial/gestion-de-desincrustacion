import { Hono } from "hono";
import { z } from "zod";
import type { RoleKey } from "../../../db/schema/people.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { SCHEDULING_SETTING_KEYS } from "../../shared/schemas/catalog.ts";
import { isoDateSchema } from "../../shared/schemas/common.ts";
import type { PlanSelection } from "../../shared/schemas/scheduling.ts";
import { addDays, bogotaInstant } from "../../shared/schemas/work-orders.ts";
import {
	type HolidayOverride,
	holidayDates,
	holidaysForYear,
} from "../../shared/scheduling/holidays.ts";
import {
	buildPlan,
	DEFAULT_MAX_BATCH_WRITE_SHARE,
	type PlanAsset,
	type PlanContext,
	type PlanCrew,
	type PlanRules,
	type SchedulePlan,
	schedulePlanSchema,
	WRITES_PER_ORDER,
	writeBudget,
} from "../../shared/scheduling/plan.ts";
import {
	daysBetween,
	fromRrule,
	type IsoWeekday,
	monthRange,
	monthsBetween,
	toRrule,
} from "../../shared/scheduling/recurrence.ts";
import type { WorkOrderStatus } from "../../shared/work-order/states.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv, CurrentUser } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { sitesInScope } from "./catalog.ts";
import { nextCodes } from "./work-orders.ts";

/**
 * Planes masivos y lotes de programación (§4.2, ADR 0019 y 0020).
 * Un plan guarda la regla; un lote la materializa por tramos mensuales que el servidor
 * regenera desde la regla, con las OD ocultas (`staged = 1`) hasta activar el lote.
 */

const WRITE: RoleKey[] = ["coordinator", "admin"];
const READ: RoleKey[] = ["coordinator", "quality", "admin"];
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const DEFAULT_MAX_REWORK = 2;
/** Filas por instrucción INSERT … SELECT FROM json_each (mantiene el parámetro por debajo de 2 MB). */
const INSERT_ROWS = 500;
const EDITABLE = new Set<WorkOrderStatus>(["scheduled", "assigned"]);
const ACTIVE_STATUSES = "('cancelled', 'not_executed')";
const LOAD_MAX_DAYS = 92;

type D1 = D1Database;

function forbidden(detail = "Su rol no permite realizar esta acción."): never {
	throw new ApiError(403, "forbidden", "No tiene permiso", detail);
}
function conflict(code: string, title: string, detail?: string): never {
	throw new ApiError(409, code, title, detail);
}
const hasRole = (user: CurrentUser, roles: RoleKey[]) =>
	user.roles.some((g) => roles.includes(g.role));

async function ensureScope(db: D1, user: CurrentUser, roles: RoleKey[], siteId: string) {
	const scope = await sitesInScope(db, user, roles);
	if (scope !== null && !scope.has(siteId)) forbidden("La sede está fuera de su alcance.");
}

interface PlanRow {
	id: string;
	name: string;
	siteId: string;
	selectionJson: string;
	rrule: string;
	windowStart: string | null;
	windowEnd: string | null;
	startsOn: string;
	endsOn: string;
	distributeByCrew: number;
	createdAt: string;
}
const PLAN_SELECT = `SELECT id, name, site_id AS siteId, selection_json AS selectionJson, rrule,
	window_start AS windowStart, window_end AS windowEnd, starts_on AS startsOn, ends_on AS endsOn,
	distribute_by_crew AS distributeByCrew, created_at AS createdAt FROM schedule_plans`;

function planOut(row: PlanRow) {
	const recurrence = fromRrule(row.rrule);
	if (!recurrence) throw new ApiError(500, "invalid_rrule", "La regla del plan no es válida");
	return {
		id: row.id,
		name: row.name,
		siteId: row.siteId,
		selection: JSON.parse(row.selectionJson) as PlanSelection,
		recurrence,
		rrule: row.rrule,
		startsOn: row.startsOn,
		endsOn: row.endsOn,
		windowStart: row.windowStart,
		windowEnd: row.windowEnd,
		distributeByCrew: row.distributeByCrew === 1,
		createdAt: row.createdAt,
	};
}
type PlanOut = ReturnType<typeof planOut>;

async function loadPlan(db: D1, id: string): Promise<PlanOut> {
	const row = await db.prepare(`${PLAN_SELECT} WHERE id = ?`).bind(id).first<PlanRow>();
	if (!row) throw new ApiError(404, "not_found", "Plan no encontrado");
	return planOut(row);
}

const rulesOf = (p: PlanOut | SchedulePlan): PlanRules => ({
	recurrence: p.recurrence,
	startsOn: p.startsOn,
	endsOn: p.endsOn,
	windowStart: p.windowStart,
	windowEnd: p.windowEnd,
	distributeByCrew: p.distributeByCrew,
});

interface ContextAsset extends PlanAsset {
	typeId: string;
}

/**
 * Datos que necesita `buildPlan` para una sede y un rango: activos seleccionados (sin los
 * equipos ubicados en una habitación, ADR 0018), servicios, cuadrillas, festivos, carga
 * existente y activos ya programados. Siete consultas, ninguna por activo.
 */
async function loadContext(
	db: D1,
	siteId: string,
	selection: PlanSelection,
	from: string,
	to: string,
	/** Los festivos cubren toda la vigencia: los desfases y los corrimientos los miran fuera del tramo. */
	holidayRange: { from: string; to: string } = { from, to },
): Promise<Omit<PlanContext, "assets"> & { assets: ContextAsset[]; inRoomExcluded: number }> {
	const where = ["f.site_id = ?", "a.active = 1"];
	const params: unknown[] = [siteId];
	const inList = (col: string, values: readonly string[]) => {
		if (values.length === 0) return;
		where.push(`${col} IN (SELECT value FROM json_each(?))`);
		params.push(JSON.stringify(values));
	};
	if (selection.assetIds.length > 0) inList("a.id", selection.assetIds);
	else {
		inList("a.class", selection.classes);
		inList("a.unit_id", selection.unitIds);
		inList("a.asset_type_id", selection.assetTypeIds);
		inList("u.risk_level", selection.riskLevels);
	}
	const assetSql = `FROM assets a JOIN asset_types t ON t.id = a.asset_type_id JOIN units u ON u.id = a.unit_id
		JOIN floors f ON f.id = u.floor_id WHERE ${where.join(" AND ")}`;
	const years = [];
	for (let y = Number(holidayRange.from.slice(0, 4)); y <= Number(holidayRange.to.slice(0, 4)); y++)
		years.push(String(y));

	const [assets, inRoom, units, crews, rules, overrides, load, taken] = await db.batch([
		db
			.prepare(
				`SELECT a.id, a.code, a.unit_id AS unitId, a.status, a.asset_type_id AS typeId,
				t.standard_minutes AS minutes, t.suggested_frequency_days AS suggested
				${assetSql} AND NOT (a.class = 'equipment' AND a.room_id IS NOT NULL) ORDER BY a.code`,
			)
			.bind(...params),
		db
			.prepare(
				`SELECT COUNT(*) AS n ${assetSql} AND a.class = 'equipment' AND a.room_id IS NOT NULL`,
			)
			.bind(...params),
		db
			.prepare(
				`SELECT u.id, u.name, u.window_start AS windowStart, u.window_end AS windowEnd,
				u.skip_sundays AS skipSundays, u.skip_holidays AS skipHolidays
				FROM units u JOIN floors f ON f.id = u.floor_id WHERE f.site_id = ?`,
			)
			.bind(siteId),
		db
			.prepare(
				`SELECT id, name, capacity_minutes AS capacityMinutes, work_days AS workDays
				FROM crews WHERE site_id = ? AND active = 1`,
			)
			.bind(siteId),
		db.prepare(
			`SELECT asset_type_id AS typeId, unit_id AS unitId, every_days AS everyDays
			FROM frequency_rules r WHERE version = (SELECT MAX(version) FROM frequency_rules x
			WHERE x.asset_type_id = r.asset_type_id AND x.unit_id = r.unit_id)`,
		),
		db
			.prepare(
				"SELECT date, name, kind FROM holidays WHERE substr(date, 1, 4) IN (SELECT value FROM json_each(?))",
			)
			.bind(JSON.stringify(years)),
		db
			.prepare(
				`SELECT wo.scheduled_date AS date, wo.crew_id AS crewId, SUM(t.standard_minutes) AS minutes
				FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN asset_types t ON t.id = a.asset_type_id
				JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				WHERE f.site_id = ? AND wo.staged = 0 AND wo.status NOT IN ${ACTIVE_STATUSES}
				AND wo.scheduled_date BETWEEN ? AND ? GROUP BY wo.scheduled_date, wo.crew_id`,
			)
			.bind(siteId, from, to),
		db
			.prepare(
				`SELECT DISTINCT wo.asset_id AS assetId, wo.scheduled_date AS date
				FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN units u ON u.id = a.unit_id
				JOIN floors f ON f.id = u.floor_id
				WHERE f.site_id = ? AND wo.staged = 0 AND wo.status NOT IN ${ACTIVE_STATUSES}
				AND wo.scheduled_date BETWEEN ? AND ?`,
			)
			.bind(siteId, from, to),
	]);

	const freq = new Map<string, number>();
	for (const r of (rules?.results ?? []) as { typeId: string; unitId: string; everyDays: number }[])
		freq.set(`${r.typeId}|${r.unitId}`, r.everyDays);
	const assetRows = (assets?.results ?? []) as (Omit<ContextAsset, "everyDays"> & {
		suggested: number | null;
	})[];
	return {
		assets: assetRows.map(({ suggested, ...a }) => ({
			...a,
			everyDays:
				freq.get(`${a.typeId}|${a.unitId}`) ?? freq.get(`${a.typeId}|`) ?? suggested ?? null,
		})),
		inRoomExcluded: ((inRoom?.results ?? [])[0] as { n: number } | undefined)?.n ?? 0,
		units: (
			(units?.results ?? []) as (Omit<
				PlanContext["units"][number],
				"skipSundays" | "skipHolidays"
			> & {
				skipSundays: number;
				skipHolidays: number;
			})[]
		).map((u) => ({ ...u, skipSundays: u.skipSundays === 1, skipHolidays: u.skipHolidays === 1 })),
		crews: ((crews?.results ?? []) as (Omit<PlanCrew, "workDays"> & { workDays: string })[]).map(
			(c) => ({
				...c,
				workDays: c.workDays
					.split(",")
					.map(Number)
					.filter((d): d is IsoWeekday => d >= 1 && d <= 7),
			}),
		),
		holidays: [
			...holidayDates(
				holidayRange.from,
				holidayRange.to,
				(overrides?.results ?? []) as HolidayOverride[],
			),
		],
		load: (load?.results ?? []) as PlanContext["load"],
		taken: (taken?.results ?? []) as PlanContext["taken"],
	};
}

async function maxBatchWriteShare(db: D1): Promise<number> {
	const row = await db
		.prepare("SELECT value_json AS v FROM settings WHERE key = ? ORDER BY version DESC LIMIT 1")
		.bind(SCHEDULING_SETTING_KEYS.maxBatchWriteShare)
		.first<{ v: string }>();
	const value = row ? Number((JSON.parse(row.v) as { value?: unknown }).value) : NaN;
	return Number.isFinite(value) && value > 0 && value <= 1 ? value : DEFAULT_MAX_BATCH_WRITE_SHARE;
}

/** Versiones vigentes de plantilla y protocolo por tipo, y el máximo de reprocesos. */
async function snapshots(db: D1): Promise<Map<string, string>> {
	const [types, rework] = await db.batch([
		db.prepare(
			`SELECT t.id,
			(SELECT v.id FROM checkpoint_template_versions v WHERE v.template_id = t.checkpoint_template_id
				ORDER BY v.version DESC LIMIT 1) AS templateVersionId,
			(SELECT p.id FROM protocol_versions p WHERE p.protocol_id = t.protocol_id
				ORDER BY p.version DESC LIMIT 1) AS protocolVersionId
			FROM asset_types t`,
		),
		db.prepare(
			"SELECT value_json AS v FROM settings WHERE key = 'rework.max_attempts' ORDER BY version DESC LIMIT 1",
		),
	]);
	const rw = ((rework?.results ?? [])[0] as { v: string } | undefined)?.v;
	const max = rw ? Number((JSON.parse(rw) as { value?: unknown }).value) : NaN;
	const out = new Map<string, string>();
	for (const t of (types?.results ?? []) as {
		id: string;
		templateVersionId: string | null;
		protocolVersionId: string | null;
	}[])
		out.set(
			t.id,
			JSON.stringify({
				checkpointTemplateVersionId: t.templateVersionId,
				protocolVersionId: t.protocolVersionId,
				maxReworkAttempts: Number.isInteger(max) ? max : DEFAULT_MAX_REWORK,
			}),
		);
	return out;
}

const parseRange = (
	from: string | undefined,
	to: string | undefined,
	fallback: { from: string; to: string },
) => {
	const f = from ? isoDateSchema.safeParse(from) : null;
	const t = to ? isoDateSchema.safeParse(to) : null;
	if ((f && !f.success) || (t && !t.success))
		throw new ApiError(
			422,
			"validation_failed",
			"Hay datos por corregir",
			"Las fechas no son válidas.",
		);
	return { from: f?.data ?? fallback.from, to: t?.data ?? fallback.to };
};

// ── Planes ─────────────────────────────────────────────────────────────────

export const schedulePlanRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, READ)) forbidden();
		const scope = await sitesInScope(c.env.DB, user, READ);
		const { results } = await c.env.DB.prepare(
			`${PLAN_SELECT} WHERE active = 1 ${scope === null ? "" : "AND site_id IN (SELECT value FROM json_each(?))"}
			ORDER BY created_at DESC LIMIT 50`,
		)
			.bind(...(scope === null ? [] : [JSON.stringify([...scope])]))
			.all<PlanRow>();
		return c.json({ items: results.map(planOut) });
	})
	.post("/", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const body = await readJson(c, schedulePlanSchema);
		const db = c.env.DB;
		await ensureScope(db, user, WRITE, body.siteId);
		const site = await db
			.prepare("SELECT 1 AS ok FROM sites WHERE id = ? AND active = 1")
			.bind(body.siteId)
			.first();
		if (!site)
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				siteId: ["La sede no existe o está archivada."],
			});
		const id = uuidv7();
		const rrule = toRrule(body.recurrence);
		await db
			.prepare(
				`INSERT INTO schedule_plans (id, name, site_id, selection_json, rrule, window_start, window_end,
				starts_on, ends_on, distribute_by_crew, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				body.name,
				body.siteId,
				JSON.stringify(body.selection),
				rrule,
				body.windowStart,
				body.windowEnd,
				body.startsOn,
				body.endsOn,
				body.distributeByCrew ? 1 : 0,
				user.id,
			)
			.run();
		await audit(c, {
			action: "schedule_plan.created",
			entity: "schedule_plan",
			entityId: id,
			diff: { name: body.name, rrule, startsOn: body.startsOn, endsOn: body.endsOn },
		});
		return c.json(await loadPlan(db, id), 201);
	})
	.get("/:id", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, READ)) forbidden();
		const plan = await loadPlan(c.env.DB, c.req.param("id"));
		await ensureScope(c.env.DB, user, READ, plan.siteId);
		return c.json(plan);
	})
	/** Datos para la previsualización en el navegador (ADR 0019). */
	.get("/:id/context", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const plan = await loadPlan(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, plan.siteId);
		const range = parseRange(c.req.query("from"), c.req.query("to"), {
			from: plan.startsOn,
			to: plan.endsOn,
		});
		const [ctx, share] = await Promise.all([
			loadContext(db, plan.siteId, plan.selection, range.from, range.to, {
				from: plan.startsOn,
				to: plan.endsOn,
			}),
			maxBatchWriteShare(db),
		]);
		return c.json({
			plan,
			context: { ...ctx, assets: ctx.assets.map(({ typeId: _t, ...a }) => a) },
			maxBatchWriteShare: share,
			writesPerOrder: WRITES_PER_ORDER,
		});
	});

// ── Lotes ──────────────────────────────────────────────────────────────────

interface BatchRow {
	id: string;
	source: "plan" | "import" | "bulk_edit";
	planId: string | null;
	planName: string | null;
	siteId: string;
	siteName: string;
	status: "staging" | "active" | "undone" | "discarded";
	expectedChunks: number;
	receivedChunks: number;
	workOrderCount: number;
	summaryJson: string | null;
	activatedAt: string | null;
	undoneAt: string | null;
	undoneByName: string | null;
	createdAt: string;
	createdByName: string | null;
}
const BATCH_SELECT = `SELECT b.id, b.source, b.plan_id AS planId, p.name AS planName, b.site_id AS siteId,
	s.name AS siteName, b.status, b.expected_chunks AS expectedChunks, b.received_chunks AS receivedChunks,
	b.work_order_count AS workOrderCount, b.summary_json AS summaryJson, b.activated_at AS activatedAt,
	b.undone_at AS undoneAt, uu.full_name AS undoneByName, b.created_at AS createdAt,
	cu.full_name AS createdByName
	FROM schedule_batches b JOIN sites s ON s.id = b.site_id LEFT JOIN schedule_plans p ON p.id = b.plan_id
	LEFT JOIN users uu ON uu.id = b.undone_by LEFT JOIN users cu ON cu.id = b.created_by`;

interface BatchSummary {
	months?: string[];
	expectedOrders?: number;
	chunks?: Record<string, { orders: number; conflicts: number; moved: number }>;
	action?: { action: string; [k: string]: unknown };
	previous?: {
		id: string;
		status: WorkOrderStatus;
		scheduledDate: string;
		windowStart: string;
		windowEnd: string;
		crewId: string | null;
		assigneeId: string | null;
	}[];
	undo?: { cancelled?: number; restored?: number; kept: { code: string; status: string }[] };
}

function batchOut(b: BatchRow) {
	const summary = (b.summaryJson ? JSON.parse(b.summaryJson) : {}) as BatchSummary;
	const { previous, ...rest } = summary;
	const undoable =
		b.status === "active" &&
		!b.undoneAt &&
		(b.source !== "bulk_edit" ||
			(summary.action?.action !== "cancel" && (previous?.length ?? 0) > 0));
	return {
		id: b.id,
		source: b.source,
		planId: b.planId,
		planName: b.planName,
		siteId: b.siteId,
		siteName: b.siteName,
		status: b.status,
		expectedChunks: b.expectedChunks,
		receivedChunks: b.receivedChunks,
		workOrderCount: b.workOrderCount,
		summary: rest,
		activatedAt: b.activatedAt,
		undoneAt: b.undoneAt,
		undoneByName: b.undoneByName,
		createdAt: b.createdAt,
		createdByName: b.createdByName,
		undoable,
	};
}

async function loadBatch(db: D1, id: string): Promise<BatchRow> {
	const row = await db.prepare(`${BATCH_SELECT} WHERE b.id = ?`).bind(id).first<BatchRow>();
	if (!row) throw new ApiError(404, "not_found", "Lote no encontrado");
	return row;
}

const createBatchSchema = z.object({
	planId: z.string({ error: "Indique el plan." }).min(1, "Indique el plan."),
	/** Cantidad que mostró la previsualización; el servidor no deja que los tramos la pasen del cupo. */
	expectedOrders: z.number().int().min(0).max(1_000_000),
});
const chunkSchema = z.object({
	month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El tramo debe ser un mes AAAA-MM."),
});

export const scheduleBatchRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, READ)) forbidden();
		const db = c.env.DB;
		const scope = await sitesInScope(db, user, READ);
		const where: string[] = [];
		const params: unknown[] = [];
		if (scope !== null) {
			where.push("b.site_id IN (SELECT value FROM json_each(?))");
			params.push(JSON.stringify([...scope]));
		}
		const siteId = c.req.query("siteId");
		if (siteId) {
			where.push("b.site_id = ?");
			params.push(siteId);
		}
		const before = c.req.query("before");
		if (before) {
			where.push("b.created_at < ?");
			params.push(before);
		}
		const { results } = await db
			.prepare(
				`${BATCH_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
				ORDER BY b.created_at DESC LIMIT 51`,
			)
			.bind(...params)
			.all<BatchRow>();
		const page = results.slice(0, 50);
		return c.json({
			items: page.map(batchOut),
			nextBefore: results.length > 50 ? (page.at(-1)?.createdAt ?? null) : null,
		});
	})
	.get("/:id", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, READ)) forbidden();
		const b = await loadBatch(c.env.DB, c.req.param("id"));
		await ensureScope(c.env.DB, user, READ, b.siteId);
		return c.json(batchOut(b));
	})
	/** Abre un lote en preparación para un plan; los tramos llegan después. */
	.post("/", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const body = await readJson(c, createBatchSchema);
		const db = c.env.DB;
		const plan = await loadPlan(db, body.planId);
		await ensureScope(db, user, WRITE, plan.siteId);
		const budget = writeBudget(body.expectedOrders, await maxBatchWriteShare(db));
		if (budget.blocked)
			throw new ApiError(
				422,
				"batch_write_limit",
				"El lote es demasiado grande",
				`Escribiría unas ${budget.writes} filas y el máximo por lote es ${budget.limit}. Acorte la vigencia o divida la selección.`,
			);
		const months = monthsBetween(plan.startsOn, plan.endsOn);
		const id = uuidv7();
		await db
			.prepare(
				`INSERT INTO schedule_batches (id, source, plan_id, site_id, status, expected_chunks, summary_json, created_by)
				VALUES (?, 'plan', ?, ?, 'staging', ?, ?, ?)`,
			)
			.bind(
				id,
				plan.id,
				plan.siteId,
				months.length,
				JSON.stringify({ months, expectedOrders: body.expectedOrders, chunks: {} }),
				user.id,
			)
			.run();
		await audit(c, {
			action: "schedule_batch.created",
			entity: "schedule_batch",
			entityId: id,
			diff: { planId: plan.id, months: months.length, expectedOrders: body.expectedOrders },
		});
		return c.json(batchOut(await loadBatch(db, id)), 201);
	})
	/** Un tramo mensual: el servidor lo regenera desde la regla guardada y lo inserta oculto. */
	.post("/:id/chunks", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const { month } = await readJson(c, chunkSchema);
		const db = c.env.DB;
		const batch = await loadBatch(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, batch.siteId);
		if (batch.status !== "staging" || !batch.planId)
			conflict("batch_not_staging", "El lote ya no está en preparación");
		const summary = JSON.parse(batch.summaryJson ?? "{}") as BatchSummary;
		if (!summary.months?.includes(month))
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				month: ["Ese mes no está en la vigencia del plan."],
			});
		if (summary.chunks?.[month]) conflict("chunk_already_received", "Ese tramo ya se recibió");

		const plan = await loadPlan(db, batch.planId);
		const range = monthRange(month, plan.startsOn, plan.endsOn);
		const [ctx, snaps, share] = await Promise.all([
			// Los festivos cubren la vigencia completa para que el tramo coincida con la previsualización.
			loadContext(db, plan.siteId, plan.selection, range.from, range.to, {
				from: plan.startsOn,
				to: plan.endsOn,
			}),
			snapshots(db),
			maxBatchWriteShare(db),
		]);
		const result = buildPlan(rulesOf(plan), ctx, range);
		const budget = writeBudget(batch.workOrderCount + result.orders.length, share);
		if (budget.blocked)
			throw new ApiError(
				422,
				"batch_write_limit",
				"El lote es demasiado grande",
				`Con este tramo escribiría unas ${budget.writes} filas y el máximo por lote es ${budget.limit}.`,
			);
		const types = new Map(ctx.assets.map((a) => [a.id, a.typeId]));
		const codes = result.orders.length
			? await nextCodes(db, Number(month.slice(0, 4)), result.orders.length)
			: [];
		const rows = result.orders.map((o, i) => ({
			id: uuidv7(),
			code: codes[i],
			assetId: o.assetId,
			date: o.date,
			ws: bogotaInstant(o.date, o.windowStart),
			we: bogotaInstant(o.date, o.windowEnd),
			status: o.crewId ? "assigned" : "scheduled",
			crewId: o.crewId,
			snapshot: snaps.get(types.get(o.assetId) ?? "") ?? "{}",
		}));
		const statements: D1PreparedStatement[] = [
			// Llave única del tramo: si llega dos veces a la vez, el segundo lote de instrucciones falla entero.
			db
				.prepare("INSERT INTO sequences (name, value) VALUES (?, 1)")
				.bind(`chunk:${batch.id}:${month}`),
		];
		for (let i = 0; i < rows.length; i += INSERT_ROWS)
			statements.push(
				db
					.prepare(
						`INSERT INTO work_orders (id, code, asset_id, kind, priority, scheduled_date, window_start, window_end,
						status, crew_id, plan_id, batch_id, versions_snapshot_json, staged, created_by)
						SELECT json_extract(value, '$.id'), json_extract(value, '$.code'), json_extract(value, '$.assetId'),
						'scheduled', 3, json_extract(value, '$.date'), json_extract(value, '$.ws'), json_extract(value, '$.we'),
						json_extract(value, '$.status'), json_extract(value, '$.crewId'), ?, ?,
						json_extract(value, '$.snapshot'), 1, ? FROM json_each(?)`,
					)
					.bind(plan.id, batch.id, user.id, JSON.stringify(rows.slice(i, i + INSERT_ROWS))),
			);
		statements.push(
			db
				.prepare(
					`UPDATE schedule_batches SET received_chunks = received_chunks + 1,
					work_order_count = work_order_count + ?, summary_json = json_set(summary_json, ?, json(?)),
					updated_at = ${NOW} WHERE id = ? AND status = 'staging'`,
				)
				.bind(
					rows.length,
					`$.chunks."${month}"`,
					JSON.stringify({
						orders: rows.length,
						conflicts: result.conflicts.length,
						moved: result.moved,
					}),
					batch.id,
				),
		);
		try {
			await db.batch(statements);
		} catch (e) {
			if (String(e).includes("UNIQUE"))
				conflict("chunk_already_received", "Ese tramo ya se recibió");
			throw e;
		}
		return c.json({
			month,
			orders: rows.length,
			conflicts: result.conflicts.length,
			moved: result.moved,
			receivedChunks: batch.receivedChunks + 1,
			expectedChunks: batch.expectedChunks,
		});
	})
	/** Activa el lote: todas sus OD aparecen a la vez con una sola instrucción (ADR 0019). */
	.post("/:id/activate", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const batch = await loadBatch(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, batch.siteId);
		if (batch.status !== "staging")
			conflict("batch_not_staging", "El lote ya no está en preparación");
		if (batch.receivedChunks < batch.expectedChunks)
			conflict(
				"batch_incomplete",
				"Faltan tramos por enviar",
				`Se recibieron ${batch.receivedChunks} de ${batch.expectedChunks} tramos.`,
			);
		await db.batch([
			db
				.prepare("UPDATE work_orders SET staged = 0 WHERE batch_id = ? AND staged = 1")
				.bind(batch.id),
			db
				.prepare(
					`UPDATE schedule_batches SET status = 'active', activated_at = ${NOW}, updated_at = ${NOW}
					WHERE id = ? AND status = 'staging'`,
				)
				.bind(batch.id),
		]);
		await audit(c, {
			action: "schedule_batch.activated",
			entity: "schedule_batch",
			entityId: batch.id,
			diff: { planId: batch.planId, workOrders: batch.workOrderCount },
		});
		return c.json(batchOut(await loadBatch(db, batch.id)));
	})
	/** Descarta un lote en preparación: sus OD ocultas se cancelan, nunca se borran. */
	.post("/:id/discard", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const batch = await loadBatch(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, batch.siteId);
		if (batch.status !== "staging")
			conflict("batch_not_staging", "El lote ya no está en preparación");
		await db.batch([
			db
				.prepare(
					`UPDATE work_orders SET status = 'cancelled', cancel_reason = 'batch_undone', updated_at = ${NOW}
					WHERE batch_id = ? AND staged = 1`,
				)
				.bind(batch.id),
			db
				.prepare(
					`UPDATE schedule_batches SET status = 'discarded', undone_at = ${NOW}, undone_by = ?, updated_at = ${NOW}
					WHERE id = ? AND status = 'staging'`,
				)
				.bind(user.id, batch.id),
		]);
		await audit(c, {
			action: "schedule_batch.discarded",
			entity: "schedule_batch",
			entityId: batch.id,
			diff: { workOrders: batch.workOrderCount },
		});
		return c.json(batchOut(await loadBatch(db, batch.id)));
	})
	/** Deshace un lote activo (ADR 0020). */
	.post("/:id/undo", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const batch = await loadBatch(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, batch.siteId);
		if (batch.status !== "active" || batch.undoneAt)
			conflict(
				"batch_not_undoable",
				"Este lote no se puede deshacer",
				"Ya se deshizo o no está activo.",
			);
		const summary = JSON.parse(batch.summaryJson ?? "{}") as BatchSummary;
		let undo: NonNullable<BatchSummary["undo"]>;

		if (batch.source === "bulk_edit") {
			if (summary.action?.action === "cancel" || !summary.previous?.length)
				conflict(
					"batch_not_undoable",
					"Este lote no se puede deshacer",
					"Una cancelación masiva no se deshace, porque CANCELADA es un estado final.",
				);
			const { results: current } = await db
				.prepare(
					`SELECT id, code, status FROM work_orders WHERE id IN (SELECT value FROM json_each(?)) AND staged = 0`,
				)
				.bind(JSON.stringify(summary.previous.map((p) => p.id)))
				.all<{ id: string; code: string; status: WorkOrderStatus }>();
			const byId = new Map(current.map((r) => [r.id, r]));
			const restore = summary.previous.filter((p) => {
				const now = byId.get(p.id);
				return now && EDITABLE.has(now.status) && EDITABLE.has(p.status);
			});
			const keep = new Set(restore.map((p) => p.id));
			undo = {
				restored: restore.length,
				kept: current
					.filter((r) => !keep.has(r.id))
					.map((r) => ({ code: r.code, status: r.status })),
			};
			const statements = restore.map((p) =>
				db
					.prepare(
						`UPDATE work_orders SET status = ?, scheduled_date = ?, window_start = ?, window_end = ?,
						crew_id = ?, assignee_id = ?, updated_at = ${NOW} WHERE id = ? AND status IN ('scheduled', 'assigned')`,
					)
					.bind(
						p.status,
						p.scheduledDate,
						p.windowStart,
						p.windowEnd,
						p.crewId,
						p.assigneeId,
						p.id,
					),
			);
			statements.push(markUndone(db, batch.id, user.id, undo));
			await db.batch(statements);
		} else {
			const { results: kept } = await db
				.prepare(
					`SELECT code, status FROM work_orders WHERE batch_id = ? AND staged = 0
					AND status NOT IN ('scheduled', 'assigned') AND COALESCE(cancel_reason, '') <> 'batch_undone'
					ORDER BY code LIMIT 500`,
				)
				.bind(batch.id)
				.all<{ code: string; status: string }>();
			const [cancelled] = await db.batch([
				db
					.prepare(
						`UPDATE work_orders SET status = 'cancelled', cancel_reason = 'batch_undone', updated_at = ${NOW}
						WHERE batch_id = ? AND staged = 0 AND status IN ('scheduled', 'assigned')`,
					)
					.bind(batch.id),
				markUndone(db, batch.id, user.id, { kept }),
			]);
			undo = { cancelled: cancelled?.meta.changes ?? 0, kept };
			await db
				.prepare(
					"UPDATE schedule_batches SET summary_json = json_set(summary_json, '$.undo', json(?)) WHERE id = ?",
				)
				.bind(JSON.stringify(undo), batch.id)
				.run();
		}
		await audit(c, {
			action: "schedule_batch.undone",
			entity: "schedule_batch",
			entityId: batch.id,
			diff: {
				source: batch.source,
				cancelled: undo.cancelled,
				restored: undo.restored,
				kept: undo.kept.length,
			},
		});
		return c.json({ ...undo, batch: batchOut(await loadBatch(db, batch.id)) });
	});

function markUndone(db: D1, id: string, userId: string, undo: NonNullable<BatchSummary["undo"]>) {
	return db
		.prepare(
			`UPDATE schedule_batches SET status = 'undone', undone_at = ${NOW}, undone_by = ?, updated_at = ${NOW},
			summary_json = json_set(COALESCE(summary_json, '{}'), '$.undo', json(?)) WHERE id = ? AND status = 'active'`,
		)
		.bind(userId, JSON.stringify(undo), id);
}

// ── Carga por día y cuadrilla ──────────────────────────────────────────────

export const scheduleLoadRoutes = new Hono<AppEnv>().use(requireAuth).get("/load", async (c) => {
	const user = c.get("user");
	if (!hasRole(user, READ)) forbidden();
	const db = c.env.DB;
	const siteId = c.req.query("siteId");
	if (!siteId)
		throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
			siteId: ["Elija la sede."],
		});
	await ensureScope(db, user, READ, siteId);
	const today = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
	const range = parseRange(c.req.query("from"), c.req.query("to"), {
		from: today,
		to: addDays(today, 30),
	});
	if (range.to < range.from || daysBetween(range.from, range.to) > LOAD_MAX_DAYS)
		throw new ApiError(
			422,
			"validation_failed",
			"Hay datos por corregir",
			`Consulte máximo ${LOAD_MAX_DAYS} días a la vez.`,
		);
	const [load, crews] = await db.batch([
		db
			.prepare(
				`SELECT wo.scheduled_date AS date, wo.crew_id AS crewId, COUNT(*) AS orders,
				SUM(t.standard_minutes) AS minutes
				FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN asset_types t ON t.id = a.asset_type_id
				JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				WHERE f.site_id = ? AND wo.staged = 0 AND wo.status NOT IN ${ACTIVE_STATUSES}
				AND wo.scheduled_date BETWEEN ? AND ? GROUP BY wo.scheduled_date, wo.crew_id
				ORDER BY wo.scheduled_date`,
			)
			.bind(siteId, range.from, range.to),
		db
			.prepare(
				`SELECT id, name, capacity_minutes AS capacityMinutes, work_days AS workDays
				FROM crews WHERE site_id = ? AND active = 1 ORDER BY name`,
			)
			.bind(siteId),
	]);
	return c.json({ ...range, items: load?.results ?? [], crews: crews?.results ?? [] });
});

// ── Festivos ───────────────────────────────────────────────────────────────

const holidayPutSchema = z.object({
	kind: z.enum(["added", "disabled"], { error: "Indique si agrega o desactiva el festivo." }),
	name: z.string().trim().max(80, "Use máximo 80 caracteres.").default(""),
});

export const holidayRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		const year = Number(c.req.query("year") ?? new Date().getUTCFullYear());
		if (!Number.isInteger(year) || year < 2000 || year > 2100)
			throw new ApiError(
				422,
				"validation_failed",
				"Hay datos por corregir",
				"El año no es válido.",
			);
		const { results } = await c.env.DB.prepare(
			"SELECT date, name, kind FROM holidays WHERE substr(date, 1, 4) = ?",
		)
			.bind(String(year))
			.all<HolidayOverride>();
		return c.json({ year, items: holidaysForYear(year, results) });
	})
	.put("/:date", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, ["admin"])) forbidden();
		const date = isoDateSchema.safeParse(c.req.param("date"));
		if (!date.success)
			throw new ApiError(
				422,
				"validation_failed",
				"Hay datos por corregir",
				"La fecha no es válida.",
			);
		const body = await readJson(c, holidayPutSchema);
		if (body.kind === "added" && body.name.length < 3)
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				name: ["Escriba el nombre del festivo."],
			});
		await c.env.DB.prepare(
			`INSERT INTO holidays (date, name, kind, created_by) VALUES (?, ?, ?, ?)
			ON CONFLICT(date) DO UPDATE SET name = excluded.name, kind = excluded.kind, updated_at = ${NOW}`,
		)
			.bind(date.data, body.name, body.kind, user.id)
			.run();
		await audit(c, {
			action: body.kind === "added" ? "holiday.added" : "holiday.disabled",
			entity: "holiday",
			entityId: date.data,
			diff: { name: body.name },
		});
		const year = Number(date.data.slice(0, 4));
		const { results } = await c.env.DB.prepare(
			"SELECT date, name, kind FROM holidays WHERE substr(date, 1, 4) = ?",
		)
			.bind(String(year))
			.all<HolidayOverride>();
		return c.json({ year, items: holidaysForYear(year, results) });
	})
	/** Quita el ajuste: el día vuelve a lo que diga el cálculo. */
	.delete("/:date", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, ["admin"])) forbidden();
		const date = c.req.param("date");
		const r = await c.env.DB.prepare("DELETE FROM holidays WHERE date = ?").bind(date).run();
		if (r.meta.changes === 0) throw new ApiError(404, "not_found", "Ese día no tiene ajustes");
		await audit(c, { action: "holiday.reset", entity: "holiday", entityId: date });
		return c.body(null, 204);
	});
