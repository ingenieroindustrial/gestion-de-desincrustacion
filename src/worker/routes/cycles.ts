import { Hono } from "hono";
import { uuidv7 } from "../../shared/ids.ts";
import { WORK_END, WORK_START } from "../../shared/round/hours.ts";
import { addDays, bogotaInstant } from "../../shared/schemas/work-orders.ts";
import { writeBudget } from "../../shared/scheduling/budget.ts";
import {
	addAreasSchema,
	type AreaRule,
	areaRulesSchema,
	canOpenCycle,
	CYCLE_MAX_DAYS,
	CYCLE_START_WINDOW,
	cycleLength,
	DEFAULT_CYCLE_DAYS,
	DEFAULT_DAILY_GOAL,
	openCycleSchema,
	updateCycleSchema,
} from "../../shared/scheduling/cycle.ts";
import { type HolidayOverride, holidayDates } from "../../shared/scheduling/holidays.ts";
import { todayInBogota } from "../../shared/work-order/overdue.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import {
	ensureScope,
	invalid,
	OPERATE,
	READ_ORDERS,
	READ_REPORTS,
	requireAny,
} from "../http/access.ts";
import { idempotent } from "../http/idempotency.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { sitesInScope } from "./catalog.ts";
import { LAST_VISIT_SQL } from "./last-visit.ts";
import { maxBatchWriteShare, snapshots } from "./schedule-batches.ts";
import { nextCodes } from "./work-orders.ts";

/**
 * Ciclos de programación (ADR 0046). Abrir un ciclo crea una orden por área con la misma fecha
 * límite: el día de cierre. No hay día asignado; Seguimiento marca lo que se va haciendo.
 */

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

type D1 = D1Database;

/** Lo que entra a un ciclo: áreas en servicio que no se atienden con la habitación donde están (ADR 0018). */
const SCHEDULABLE =
	"a.active = 1 AND a.status = 'active' AND NOT (a.class = 'equipment' AND a.room_id IS NOT NULL)";

const AREA_FROM = `FROM assets a JOIN asset_types t ON t.id = a.asset_type_id JOIN units u ON u.id = a.unit_id
	JOIN floors f ON f.id = u.floor_id LEFT JOIN schedule_rules r ON r.asset_id = a.id`;

interface CycleRow {
	id: string;
	siteId: string;
	startsOn: string;
	endsOn: string;
	batchId: string;
	/** Áreas del ciclo, con las que no se hicieron antes del cierre. */
	total: number;
	done: number;
	pending: number;
}

const CYCLE_SELECT = `SELECT c.id, c.site_id AS siteId, c.starts_on AS startsOn, c.ends_on AS endsOn,
	c.batch_id AS batchId, COUNT(w.id) AS total, COALESCE(SUM(w.status IN ('done', 'closed')), 0) AS done,
	COALESCE(SUM(w.status = 'scheduled'), 0) AS pending
	FROM cycles c LEFT JOIN work_orders w ON w.cycle_id = c.id AND w.staged = 0
		AND (w.status <> 'cancelled' OR w.cancel_reason = 'carried_over')
	WHERE c.cancelled_at IS NULL`;

/** Ciclos vigentes de la sede, del más reciente al más antiguo. */
async function siteCycles(db: D1, siteId: string, limit: number): Promise<CycleRow[]> {
	const { results } = await db
		.prepare(`${CYCLE_SELECT} AND c.site_id = ? GROUP BY c.id ORDER BY c.starts_on DESC LIMIT ?`)
		.bind(siteId, limit)
		.all<CycleRow>();
	return results;
}

/** Meta diaria y duración del ciclo, con sus valores por defecto. */
async function cycleSettings(db: D1): Promise<{ goal: number; days: number }> {
	const { results } = await db
		.prepare(
			`SELECT s.key, json_extract(s.value_json, '$.value') AS value FROM settings s
			WHERE s.key IN ('scheduling.daily_goal', 'scheduling.cycle_days')
			AND s.version = (SELECT MAX(x.version) FROM settings x WHERE x.key = s.key)`,
		)
		.all<{ key: string; value: number }>();
	const of = (key: string, fallback: number) =>
		results.find((r) => r.key === key)?.value ?? fallback;
	return {
		goal: of("scheduling.daily_goal", DEFAULT_DAILY_GOAL),
		days: of("scheduling.cycle_days", DEFAULT_CYCLE_DAYS),
	};
}

/**
 * Avance del ciclo que está en curso (o del último) y lo realizado cada día. Lo realizado por
 * día cuenta también las órdenes puntuales; el avance, solo las áreas del ciclo.
 */
export async function cycleProgress(db: D1, siteId: string, cycleId?: string) {
	const today = todayInBogota();
	const [cycles, settings] = await Promise.all([siteCycles(db, siteId, 24), cycleSettings(db)]);
	const cycle =
		(cycleId ? cycles.find((c) => c.id === cycleId) : undefined) ??
		cycles.find((c) => c.startsOn <= today) ??
		cycles[0] ??
		null;
	const from = cycle && cycle.startsOn < today ? cycle.startsOn : today;
	const [days, overrides] = await db.batch([
		db
			.prepare(
				`SELECT date(w.done_at, '-5 hours') AS date, COUNT(*) AS n, SUM(w.cycle_id IS ?4) AS inCycle
				FROM work_orders w JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id
				JOIN floors f ON f.id = u.floor_id
				WHERE w.done_at >= ?1 AND w.done_at < ?2 AND f.site_id = ?3 AND w.staged = 0
				GROUP BY date ORDER BY date`,
			)
			.bind(
				bogotaInstant(from, "00:00"),
				bogotaInstant(addDays(today, 1), "00:00"),
				siteId,
				cycle?.id ?? "",
			),
		db.prepare("SELECT date, name, kind FROM holidays"),
	]);
	const doneByDay = (days?.results ?? []) as { date: string; n: number; inCycle: number }[];
	const horizon = addDays(today, CYCLE_MAX_DAYS);
	const until = cycle && cycle.endsOn > horizon ? cycle.endsOn : horizon;
	return {
		siteId,
		today,
		...settings,
		cycles: cycles.map(({ siteId: _s, ...c }) => c),
		cycle: cycle && {
			id: cycle.id,
			startsOn: cycle.startsOn,
			endsOn: cycle.endsOn,
			total: cycle.total,
			done: cycle.done,
		},
		doneToday: doneByDay.find((d) => d.date === today)?.n ?? 0,
		cycleDoneToday: doneByDay.find((d) => d.date === today)?.inCycle ?? 0,
		doneByDay: doneByDay.map(({ date, n }) => ({ date, n })),
		holidays: [
			...holidayDates(from, until, (overrides?.results ?? []) as unknown as HolidayOverride[]),
		],
	};
}

/** Sin sede elegida: la del ciclo más reciente entre las permitidas. */
export async function defaultSite(db: D1, scope: Set<string> | null): Promise<string | null> {
	const row = await db
		.prepare(
			`SELECT s.id FROM sites s LEFT JOIN cycles c ON c.site_id = s.id AND c.cancelled_at IS NULL
			WHERE s.active = 1 AND (?1 IS NULL OR s.id IN (SELECT value FROM json_each(?1)))
			GROUP BY s.id ORDER BY MAX(c.starts_on) IS NULL, MAX(c.starts_on) DESC, s.name LIMIT 1`,
		)
		.bind(scope === null ? null : JSON.stringify([...scope]))
		.first<{ id: string }>();
	return row?.id ?? null;
}

/** El último ciclo vigente de la sede: el único que admite cambios. */
async function lastCycle(db: D1, id: string): Promise<CycleRow> {
	const row = await db
		.prepare(
			`${CYCLE_SELECT} AND c.id = ? AND NOT EXISTS (SELECT 1 FROM cycles n
				WHERE n.site_id = c.site_id AND n.cancelled_at IS NULL AND n.starts_on > c.starts_on) GROUP BY c.id`,
		)
		.bind(id)
		.first<CycleRow>();
	if (!row)
		throw new ApiError(
			409,
			"cycle_not_current",
			"Este ciclo ya no se puede cambiar",
			"Solo se cambia el último ciclo de la sede.",
		);
	return row;
}

interface NewOrder {
	id: string;
	typeId: string;
}

/** Crea las órdenes de las áreas, todas con el cierre del ciclo como fecha límite. */
async function orderStatement(
	db: D1,
	options: {
		cycle: Omit<CycleRow, "total" | "done" | "pending">;
		areas: NewOrder[];
		userId: string;
	},
): Promise<D1PreparedStatement> {
	const { cycle, areas, userId } = options;
	const [snaps, codes] = await Promise.all([
		snapshots(db),
		nextCodes(db, Number(todayInBogota().slice(0, 4)), areas.length),
	]);
	const rows = areas.map((a, i) => ({
		id: uuidv7(),
		code: codes[i],
		assetId: a.id,
		snapshot: snaps.get(a.typeId) ?? "{}",
	}));
	return db
		.prepare(
			`INSERT INTO work_orders (id, code, asset_id, kind, priority, scheduled_date, window_start, window_end,
				status, batch_id, cycle_id, versions_snapshot_json, staged, created_by)
				SELECT json_extract(value, '$.id'), json_extract(value, '$.code'), json_extract(value, '$.assetId'),
				'scheduled', 3, ?1, ?2, ?3, 'scheduled', ?4, ?5, json_extract(value, '$.snapshot'), 0, ?6
				FROM json_each(?7)`,
		)
		.bind(
			cycle.endsOn,
			bogotaInstant(cycle.endsOn, WORK_START),
			bogotaInstant(cycle.endsOn, WORK_END),
			cycle.batchId,
			cycle.id,
			userId,
			JSON.stringify(rows),
		);
}

/**
 * Retira las programadas pendientes: las que ya cerraron cuentan como no realizadas; las que
 * tenían una fecha futura (programación anterior a los ciclos) solo se reemplazan.
 */
const retireStatement = (db: D1, ids: readonly string[]) =>
	db
		.prepare(
			`UPDATE work_orders SET status = 'cancelled', updated_at = ${NOW},
			cancel_reason = CASE WHEN scheduled_date < ?2 THEN 'carried_over' ELSE 'batch_undone' END
			WHERE id IN (SELECT value FROM json_each(?1)) AND status = 'scheduled'`,
		)
		.bind(JSON.stringify(ids), todayInBogota());

export const cycleRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	/** Avance del ciclo: lo usan Seguimiento, Programación y Dashboard. */
	.get("/progress", async (c) => {
		const user = c.get("user");
		requireAny(user, READ_REPORTS);
		const db = c.env.DB;
		const scope = await sitesInScope(db, user, READ_REPORTS);
		const asked = c.req.query("siteId");
		if (asked) await ensureScope(db, user, READ_REPORTS, asked);
		const siteId = asked ?? (await defaultSite(db, scope));
		if (!siteId) throw new ApiError(404, "not_found", "No hay sedes activas");
		return c.json(await cycleProgress(db, siteId));
	})
	/** Todo lo que muestra Programación: ciclos, áreas y la orden de cada área en el ciclo elegido. */
	.get("/context", async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const siteId = c.req.query("siteId") ?? "";
		if (!siteId) invalid("siteId", "Elige la sede.");
		const db = c.env.DB;
		await ensureScope(db, user, OPERATE, siteId);
		const progress = await cycleProgress(db, siteId, c.req.query("cycleId"));
		const [areas, orders] = await db.batch([
			db
				.prepare(
					`SELECT a.id, a.code, a.name, t.name AS typeName, t.standard_minutes AS typeMinutes, a.unit_id AS unitId,
					u.name AS unitName, f.id AS floorId, f.name AS floorName, f.level AS floorLevel,
					COALESCE(r.included, 1) AS included, r.own_minutes AS ownMinutes, NULLIF(${LAST_VISIT_SQL}, '') AS lastVisit
					${AREA_FROM} WHERE f.site_id = ? AND ${SCHEDULABLE} ORDER BY f.level, u.name, a.code`,
				)
				.bind(siteId),
			db
				.prepare(
					`SELECT w.id, w.code, w.status, w.asset_id AS assetId, w.scheduled_date AS scheduledDate, w.done_at AS doneAt,
					us.full_name AS doneByName, w.notes, a.code AS areaCode, a.name AS areaName, u.name AS unitName, a.unit_id AS unitId,
					f.id AS floorId, f.name AS floorName
					FROM work_orders w JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id
					JOIN floors f ON f.id = u.floor_id LEFT JOIN users us ON us.id = w.done_by
					WHERE w.cycle_id = ? AND w.staged = 0
					AND (w.status <> 'cancelled' OR w.cancel_reason = 'carried_over') ORDER BY a.code`,
				)
				.bind(progress.cycle?.id ?? ""),
		]);
		return c.json({
			...progress,
			areas: ((areas?.results ?? []) as (AreaRule & Record<string, unknown>)[]).map((a) => ({
				...a,
				included: Boolean(a.included),
			})),
			orders: orders?.results ?? [],
		});
	})
	/**
	 * El ciclo día por día (ADR 0049): lo realizado, las órdenes con fecha propia que siguen
	 * pendientes y el avance de cada servicio. Lo usan Programación y Seguimiento.
	 */
	.get("/calendar", async (c) => {
		const user = c.get("user");
		requireAny(user, READ_ORDERS);
		const db = c.env.DB;
		const scope = await sitesInScope(db, user, READ_ORDERS);
		const asked = c.req.query("siteId");
		if (asked) await ensureScope(db, user, READ_ORDERS, asked);
		const siteId = asked ?? (await defaultSite(db, scope));
		if (!siteId) throw new ApiError(404, "not_found", "No hay sedes activas");
		const progress = await cycleProgress(db, siteId, c.req.query("cycleId"));
		const { cycle, cycles, today } = progress;
		if (!cycle) return c.json({ ...progress, visits: [], dated: [], units: [] });
		// Un ciclo anterior termina en su cierre: lo de después pertenece al siguiente.
		const until = cycle.id === cycles[0]?.id || cycle.endsOn > today ? today : cycle.endsOn;
		const PLACE = `JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id
			JOIN floors f ON f.id = u.floor_id`;
		const [visits, dated, units] = await db.batch([
			db
				.prepare(
					`SELECT w.id, date(w.done_at, '-5 hours') AS date, w.kind, w.cycle_id IS ?1 AS inCycle,
					a.code AS areaCode, a.name AS areaName, u.name AS unitName, f.name AS floorName,
					CASE WHEN rd.id IS NULL THEN 'none' WHEN w.status = 'closed' THEN 'signed' ELSE 'draft' END AS round,
					(SELECT COUNT(*) FROM round_signatures sg WHERE sg.round_id = rd.id AND sg.voided_at IS NULL) AS signatures
					FROM work_orders w ${PLACE} LEFT JOIN rounds rd ON rd.work_order_id = w.id
					WHERE (w.cycle_id = ?1 OR (w.done_at >= ?2 AND w.done_at < ?3)) AND f.site_id = ?4
					AND w.staged = 0 AND w.status IN ('done', 'closed') ORDER BY w.done_at, a.code`,
				)
				.bind(
					cycle.id,
					bogotaInstant(cycle.startsOn, "00:00"),
					bogotaInstant(addDays(until, 1), "00:00"),
					siteId,
				),
			db
				.prepare(
					`SELECT w.id, w.scheduled_date AS date, w.kind, a.code AS areaCode, a.name AS areaName,
					u.name AS unitName, f.name AS floorName
					FROM work_orders w ${PLACE} WHERE w.status = 'scheduled' AND w.staged = 0
					AND w.cycle_id IS NULL AND f.site_id = ? ORDER BY w.scheduled_date, a.code`,
				)
				.bind(siteId),
			db
				.prepare(
					`SELECT u.id, u.name, f.id AS floorId, f.name AS floorName, COUNT(*) AS total,
					SUM(w.status IN ('done', 'closed')) AS done
					FROM work_orders w ${PLACE} WHERE w.cycle_id = ? AND w.staged = 0
					AND (w.status <> 'cancelled' OR w.cancel_reason = 'carried_over')
					GROUP BY u.id ORDER BY f.level, u.name`,
				)
				.bind(cycle.id),
		]);
		return c.json({
			...progress,
			visits: ((visits?.results ?? []) as Record<string, unknown>[]).map((v) => ({
				...v,
				inCycle: Boolean(v.inCycle),
			})),
			dated: dated?.results ?? [],
			units: units?.results ?? [],
		});
	})
	/** Abre un ciclo con todas las áreas incluidas de la sede. */
	.post("/", idempotent, async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const body = await readJson(c, openCycleSchema);
		const db = c.env.DB;
		await ensureScope(db, user, OPERATE, body.siteId);
		const today = todayInBogota();
		if (body.endsOn < today) invalid("endsOn", "El cierre no puede ser anterior a hoy.");
		if (
			body.startsOn < addDays(today, -CYCLE_START_WINDOW) ||
			body.startsOn > addDays(today, CYCLE_START_WINDOW)
		)
			invalid("startsOn", `Elige un inicio a máximo ${CYCLE_START_WINDOW} días de hoy.`);
		const [[last], areas, pending, share] = await Promise.all([
			siteCycles(db, body.siteId, 1),
			db
				.prepare(
					`SELECT a.id, a.asset_type_id AS typeId, ${LAST_VISIT_SQL} AS lastVisit ${AREA_FROM}
					WHERE f.site_id = ? AND ${SCHEDULABLE} AND COALESCE(r.included, 1) = 1 ORDER BY lastVisit, a.code`,
				)
				.bind(body.siteId)
				.all<NewOrder>(),
			db
				.prepare(
					`SELECT w.id FROM work_orders w JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id
					JOIN floors f ON f.id = u.floor_id WHERE f.site_id = ? AND w.staged = 0 AND w.status = 'scheduled'
					AND w.kind = 'scheduled'`,
				)
				.bind(body.siteId)
				.all<{ id: string }>(),
			maxBatchWriteShare(db),
		]);
		if (last && !canOpenCycle(last, today))
			throw new ApiError(
				409,
				"cycle_open",
				"El ciclo actual sigue abierto",
				"Todavía tiene áreas pendientes. Termínalo o adelanta su fecha de cierre.",
			);
		if (last && body.startsOn <= last.startsOn)
			invalid("startsOn", "Debe empezar después del ciclo anterior.");
		if (last && last.endsOn < today && body.startsOn <= last.endsOn)
			invalid("startsOn", "Debe empezar después del cierre del ciclo anterior.");
		if (areas.results.length === 0) invalid("siteId", "Esta sede no tiene áreas para programar.");
		const budget = writeBudget(areas.results.length, share);
		if (budget.blocked)
			throw new ApiError(
				422,
				"batch_write_limit",
				"El ciclo es demasiado grande",
				`Escribiría unas ${budget.writes} filas y el máximo por lote es ${budget.limit}.`,
			);
		const cycle = { id: uuidv7(), batchId: uuidv7(), ...body };
		const carried = pending.results.map((p) => p.id);
		// Un ciclo terminado antes de tiempo cierra el día anterior al siguiente.
		const trim = last && last.endsOn >= body.startsOn ? last : null;
		const insert = await orderStatement(db, { cycle, areas: areas.results, userId: user.id });
		try {
			await db.batch([
				db
					.prepare(
						`INSERT INTO schedule_batches (id, source, site_id, status, expected_chunks, received_chunks,
						work_order_count, summary_json, activated_at, created_by)
						VALUES (?, 'cycle', ?, 'active', 1, 1, ?, ?, ${NOW}, ?)`,
					)
					.bind(
						cycle.batchId,
						body.siteId,
						areas.results.length,
						JSON.stringify({
							cycle: { startsOn: body.startsOn, endsOn: body.endsOn },
							carried,
							...(trim ? { trimmed: { id: trim.id, endsOn: trim.endsOn } } : {}),
						}),
						user.id,
					),
				db
					.prepare(
						"INSERT INTO cycles (id, site_id, starts_on, ends_on, batch_id, created_by) VALUES (?, ?, ?, ?, ?, ?)",
					)
					.bind(cycle.id, body.siteId, body.startsOn, body.endsOn, cycle.batchId, user.id),
				retireStatement(db, carried),
				insert,
				...(trim
					? [
							db
								.prepare(`UPDATE cycles SET ends_on = ?, updated_at = ${NOW} WHERE id = ?`)
								.bind(addDays(body.startsOn, -1), trim.id),
						]
					: []),
			]);
		} catch (e) {
			if (String(e).includes("UNIQUE"))
				throw new ApiError(409, "cycle_open", "Ese ciclo ya se abrió", "Recarga la página.");
			throw e;
		}
		await audit(c, {
			action: "cycle.opened",
			entity: "cycle",
			entityId: cycle.id,
			diff: {
				startsOn: body.startsOn,
				endsOn: body.endsOn,
				areas: areas.results.length,
				carriedOver: carried.length,
			},
		});
		return c.json({ id: cycle.id, areas: areas.results.length, carriedOver: carried.length }, 201);
	})
	/** Cambia la fecha de cierre; las áreas pendientes toman la nueva fecha límite. */
	.patch("/:id", async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const { endsOn } = await readJson(c, updateCycleSchema);
		const db = c.env.DB;
		const cycle = await lastCycle(db, c.req.param("id"));
		await ensureScope(db, user, OPERATE, cycle.siteId);
		if (endsOn < cycle.startsOn) invalid("endsOn", "El cierre debe ser posterior al inicio.");
		if (endsOn < addDays(todayInBogota(), -1))
			invalid("endsOn", "El cierre no puede ser anterior a ayer.");
		if (cycleLength({ startsOn: cycle.startsOn, endsOn }) > CYCLE_MAX_DAYS)
			invalid("endsOn", `Un ciclo dura máximo ${CYCLE_MAX_DAYS} días.`);
		await db.batch([
			db
				.prepare(`UPDATE cycles SET ends_on = ?, updated_at = ${NOW} WHERE id = ?`)
				.bind(endsOn, cycle.id),
			db
				.prepare(
					`UPDATE work_orders SET scheduled_date = ?, window_start = ?, window_end = ?, updated_at = ${NOW}
					WHERE cycle_id = ? AND status = 'scheduled'`,
				)
				.bind(endsOn, bogotaInstant(endsOn, WORK_START), bogotaInstant(endsOn, WORK_END), cycle.id),
		]);
		await audit(c, {
			action: "cycle.updated",
			entity: "cycle",
			entityId: cycle.id,
			diff: { endsOn: { from: cycle.endsOn, to: endsOn } },
		});
		return c.json({ id: cycle.id, endsOn });
	})
	/** Agrega al ciclo abierto áreas nuevas, «Solo a mano» o que se habían quitado. */
	.post("/:id/areas", idempotent, async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const { assetIds } = await readJson(c, addAreasSchema);
		const db = c.env.DB;
		const cycle = await lastCycle(db, c.req.param("id"));
		await ensureScope(db, user, OPERATE, cycle.siteId);
		if (cycle.endsOn < todayInBogota())
			throw new ApiError(409, "cycle_ended", "El ciclo ya cerró", "Abre un ciclo nuevo.");
		const ids = JSON.stringify([...new Set(assetIds)]);
		const { results: areas } = await db
			.prepare(
				`SELECT a.id, a.asset_type_id AS typeId ${AREA_FROM}
				WHERE a.id IN (SELECT value FROM json_each(?1)) AND f.site_id = ?2 AND ${SCHEDULABLE}
				AND NOT EXISTS (SELECT 1 FROM work_orders w WHERE w.cycle_id = ?3 AND w.asset_id = a.id AND w.status <> 'cancelled')`,
			)
			.bind(ids, cycle.siteId, cycle.id)
			.all<NewOrder>();
		if (areas.length !== new Set(assetIds).size)
			throw new ApiError(
				409,
				"cycle_stale",
				"El ciclo cambió",
				"Alguna de esas áreas ya está en el ciclo o ya no se programa. Recarga la página.",
			);
		await db.batch([
			await orderStatement(db, { cycle, areas, userId: user.id }),
			db
				.prepare(
					`UPDATE schedule_batches SET work_order_count = work_order_count + ?, updated_at = ${NOW} WHERE id = ?`,
				)
				.bind(areas.length, cycle.batchId),
		]);
		await audit(c, {
			action: "cycle.areas_added",
			entity: "cycle",
			entityId: cycle.id,
			diff: { assetIds: areas.map((a) => a.id) },
		});
		return c.json({ added: areas.length }, 201);
	})
	/** Cambia los parámetros de una o varias áreas. */
	.put("/rules", async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const { siteId, assetIds, rule } = await readJson(c, areaRulesSchema);
		const db = c.env.DB;
		await ensureScope(db, user, OPERATE, siteId);
		const ids = [...new Set(assetIds)];
		const valid = await db
			.prepare(
				`SELECT COUNT(*) AS n ${AREA_FROM} WHERE a.id IN (SELECT value FROM json_each(?)) AND f.site_id = ?
				AND ${SCHEDULABLE}`,
			)
			.bind(JSON.stringify(ids), siteId)
			.first<{ n: number }>();
		if (valid?.n !== ids.length)
			invalid("assetIds", "Alguna de esas áreas ya no se programa en esta sede. Recarga.");
		const patch: [string, number | null][] = [];
		if (rule.included !== undefined) patch.push(["included", Number(rule.included)]);
		if (rule.ownMinutes !== undefined) patch.push(["own_minutes", rule.ownMinutes]);
		const columns = patch.map(([column]) => column);
		await db
			.prepare(
				`INSERT INTO schedule_rules (asset_id, updated_at, updated_by, ${columns.join(", ")})
				SELECT value, ${NOW}, ?, ${columns.map(() => "?").join(", ")} FROM json_each(?) WHERE true
				ON CONFLICT (asset_id) DO UPDATE SET updated_at = excluded.updated_at, updated_by = excluded.updated_by,
				${columns.map((col) => `${col} = excluded.${col}`).join(", ")}`,
			)
			.bind(user.id, ...patch.map(([, value]) => value), JSON.stringify(ids))
			.run();
		await audit(c, {
			action: "schedule_rules.updated",
			entity: "site",
			entityId: siteId,
			diff: { assetIds: ids, rule },
		});
		return c.json({ updated: ids.length });
	});
