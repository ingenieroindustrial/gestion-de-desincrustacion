import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { DAILY_METRIC_SQL, orderFactsSql } from "../../shared/kpi/aggregate.ts";
import {
	DAILY_KPIS,
	KPI_BY_KEY,
	meetsTarget,
	OVERDUE_BUCKETS,
} from "../../shared/kpi/definitions.ts";
import { pChart } from "../../shared/kpi/p-chart.ts";
import {
	addDays,
	dashboardPeriod,
	indicatorSeries,
	PERIOD_WEEKS,
	type DashboardPeriod,
	type WeeklyCount,
} from "../../shared/kpi/period.ts";
import { todayInBogota } from "../../shared/work-order/overdue.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { ApiError } from "../http/problem.ts";
import { recomputeDirtyKpis, REQUEST_RECOMPUTE_LIMIT } from "../jobs/kpi.ts";
import { READ_REPORTS } from "../http/access.ts";
import { sitesInScope } from "./catalog.ts";

/** Si no está en `settings`: n mínimo de lecturas para entrar en puntos calientes (ejemplo configurable). */
const HOTSPOT_MIN_READINGS_DEFAULT = 20;
const RATIO_DAILY = DAILY_KPIS.filter((k) => k.unit === "ratio").map((k) => k.key);
const LIVE_DRILLS = ["overdue", "signature_pending", "coverage"] as const;

const id = z.string().min(1).max(64).optional();
const Filters = z.object({
	weeks: z.coerce
		.number()
		.int()
		.refine((w) => (PERIOD_WEEKS as readonly number[]).includes(w), "Periodo no disponible.")
		.default(13),
	siteId: id,
	unitId: id,
	assetTypeId: id,
	heat: z
		.string()
		.refine((k) => RATIO_DAILY.includes(k), "Indicador no disponible.")
		.default("atp_first_pass"),
});
type FilterInput = z.infer<typeof Filters>;

const DrillQuery = Filters.extend({
	metric: z
		.string()
		.refine(
			(k) =>
				KPI_BY_KEY.get(k)?.source === "daily" || (LIVE_DRILLS as readonly string[]).includes(k),
			"Indicador no disponible.",
		),
	/** Una semana (lunes) del periodo, para profundizar desde la tendencia o el mapa de calor. */
	week: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.optional(),
	bucket: z.enum(OVERDUE_BUCKETS.map((b) => b.key) as [string, ...string[]]).optional(),
});

function invalid(message: string | undefined): never {
	throw new ApiError(422, "invalid_query", "Filtros no válidos", message);
}

interface Scope {
	filters: FilterInput;
	period: DashboardPeriod;
	/** Sedes permitidas en JSON, o NULL si ve todas. */
	allowed: string | null;
	allowedSet: Set<string> | null;
	/** `?3`…`?6` de `RANGE_FILTER_SQL`, en orden. */
	binds: [string | null, string | null, string | null, string | null];
}

/** Valida filtros y alcance por sede (siempre en el servidor). */
async function resolveScope(c: Context<AppEnv>, raw: FilterInput): Promise<Scope> {
	const allowedSet = await sitesInScope(c.env.DB, c.get("user"), [...READ_REPORTS]);
	let siteId = raw.siteId ?? null;
	if (allowedSet) {
		if (siteId && !allowedSet.has(siteId))
			throw new ApiError(403, "forbidden", "No tienes permiso", "Tu rol no incluye esta sede.");
		if (!siteId && allowedSet.size === 1) siteId = [...allowedSet][0] as string;
	}
	const allowed = allowedSet ? JSON.stringify([...allowedSet]) : null;
	return {
		filters: { ...raw, siteId: siteId ?? undefined },
		period: dashboardPeriod(todayInBogota(), raw.weeks),
		allowed,
		allowedSet,
		binds: [allowed, siteId, raw.unitId ?? null, raw.assetTypeId ?? null],
	};
}

/** Filtro común sobre OD con `a` (activo), `u` (servicio) y `f` (piso); `?1`…`?4`. */
const ORDER_SCOPE = `(?1 IS NULL OR f.site_id IN (SELECT value FROM json_each(?1)))
	AND (?2 IS NULL OR f.site_id = ?2) AND (?3 IS NULL OR a.unit_id = ?3)
	AND (?4 IS NULL OR a.asset_type_id = ?4)`;
const ORDER_FROM = `FROM work_orders w JOIN assets a ON a.id = w.asset_id
	JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id`;
/** Lo mismo sobre `kpi_daily k`. */
const DAILY_SCOPE = `FROM kpi_daily k JOIN units u ON u.id = k.unit_id JOIN floors f ON f.id = u.floor_id
	WHERE (?1 IS NULL OR f.site_id IN (SELECT value FROM json_each(?1)))
	AND (?2 IS NULL OR f.site_id = ?2) AND (?3 IS NULL OR k.unit_id = ?3)
	AND (?4 IS NULL OR k.asset_type_id = ?4)`;
const setting = (key: string, fallback: number) =>
	`COALESCE((SELECT json_extract(value_json, '$.value') FROM settings WHERE key = '${key}' ORDER BY version DESC LIMIT 1), ${fallback})`;
/** Días de calendario que lleva vencida una orden; `?5` es la fecha de hoy. */
const DAYS_LATE = "CAST(julianday(?5) - julianday(w.scheduled_date) AS INTEGER)";
/** Cobertura del mes en curso (`?5` = AAAA-MM): última visita de cada activo, propia o del histórico. */
/** Al día si la última visita cae dentro de su frecuencia (ADR 0033); lo que va a mano no cuenta. */
const COVERED = "last >= date(?5 || '-01', '-' || (every - 1) || ' months')";
const COVERAGE_CTE = `cov AS (
	SELECT a.id, a.code, a.name, u.name AS unit, COALESCE(r.every_months, 1) AS every,
		MAX(
			COALESCE((SELECT MAX(date(w.done_at, '-5 hours')) FROM work_orders w WHERE w.asset_id = a.id AND w.status IN ('done', 'closed')), ''),
			COALESCE((SELECT MAX(v.date) FROM visit_history v WHERE v.asset_id = a.id), '')
		) AS last
	FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
		LEFT JOIN schedule_rules r ON r.asset_id = a.id
	WHERE COALESCE(r.included, 1) = 1 AND a.active = 1 AND a.status = 'active' AND NOT (a.class = 'equipment' AND a.room_id IS NOT NULL)
		AND (?1 IS NULL OR f.site_id IN (SELECT value FROM json_each(?1)))
		AND (?2 IS NULL OR f.site_id = ?2) AND (?3 IS NULL OR a.unit_id = ?3)
		AND (?4 IS NULL OR a.asset_type_id = ?4)
)`;

type Rows<T> = { results: T[] } | undefined;
const rows = <T>(r: unknown) => ((r as Rows<T>)?.results ?? []) as T[];

export const dashboardRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole(...READ_REPORTS))
	/** Tablero completo (§4.7) en un solo lote de D1. */
	.get("/", async (c) => {
		const parsed = Filters.safeParse(c.req.query());
		if (!parsed.success) invalid(parsed.error.issues[0]?.message);
		const scope = await resolveScope(c, parsed.data);
		const { period, binds, filters } = scope;
		const db = c.env.DB;
		// La preview no tiene cron: el tablero procesa primero lo pendiente.
		const recompute = await recomputeDirtyKpis(db, REQUEST_RECOMPUTE_LIMIT);
		const nowIso = new Date().toISOString();
		const today = period.to;

		const q = (sql: string, ...extra: unknown[]) => db.prepare(sql).bind(...binds, ...extra);
		const results = await db.batch([
			q(
				`SELECT k.metric_key AS metric, date(k.date, 'weekday 0', '-6 days') AS week,
					SUM(k.numerator) AS numerator, SUM(k.denominator) AS denominator
				${DAILY_SCOPE} AND k.date BETWEEN ?5 AND ?6 GROUP BY metric, week`,
				period.previousFrom,
				period.to,
			),
			q(
				`SELECT k.unit_id AS unitId, date(k.date, 'weekday 0', '-6 days') AS week,
					SUM(k.numerator) AS numerator, SUM(k.denominator) AS denominator
				${DAILY_SCOPE} AND k.metric_key = ?5 AND k.date BETWEEN ?6 AND ?7 GROUP BY unitId, week`,
				filters.heat,
				period.from,
				period.to,
			),
			db
				.prepare(
					`SELECT kpi_key AS key, unit_id AS unitId, target_x1000 AS target, is_example AS isExample
					FROM kpi_targets WHERE valid_from <= ?1 ORDER BY valid_from DESC`,
				)
				.bind(nowIso),
			// Superficies que más fallan en la primera medición.
			q(
				`SELECT r.surface, SUM(r.meets = 0) AS fails, COUNT(*) AS n
				FROM round_readings r JOIN rounds o ON o.id = r.round_id JOIN work_orders w ON w.id = o.work_order_id
				${ORDER_FROM.replace("FROM work_orders w", "")}
				WHERE ${ORDER_SCOPE} AND w.status <> 'cancelled' AND o.round_date BETWEEN ?5 AND ?6
				GROUP BY lower(r.surface) HAVING n >= ${setting("kpi.hotspot_min_readings", HOTSPOT_MIN_READINGS_DEFAULT)}
				ORDER BY CAST(fails AS REAL) / n DESC, n DESC LIMIT 10`,
				period.from,
				period.to,
			),
			q(
				`SELECT SUM(${DAYS_LATE} <= 3) AS d1to3, SUM(${DAYS_LATE} BETWEEN 4 AND 7) AS d4to7, SUM(${DAYS_LATE} > 7) AS gt7d
				${ORDER_FROM} WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status = 'scheduled' AND w.scheduled_date < ?5`,
				today,
			),
			// Rondas realizadas que esperan las firmas, con su antigüedad.
			q(
				`SELECT COUNT(*) AS n, MAX((julianday(?5) - julianday(w.done_at)) * 24) AS oldestHours,
					SUM((julianday(?5) - julianday(w.done_at)) * 24 >= ${setting("alerts.signature_pending_hours", 24)}) AS overThreshold
				${ORDER_FROM} WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status = 'done'`,
				nowIso,
			),
			// Avance del mes en curso, día por día.
			q(
				`SELECT w.scheduled_date AS date, COUNT(*) AS scheduled, SUM(w.status IN ('done', 'closed')) AS done
				${ORDER_FROM} WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status <> 'cancelled'
				AND substr(w.scheduled_date, 1, 7) = ?5 GROUP BY w.scheduled_date ORDER BY w.scheduled_date`,
				today.slice(0, 7),
			),
			q(
				`WITH ${COVERAGE_CTE} SELECT COUNT(*) AS total, SUM(${COVERED}) AS covered FROM cov`,
				today.slice(0, 7),
			),
			db.prepare(`SELECT id, name FROM sites ORDER BY name`),
			db.prepare(
				`SELECT u.id, u.name, f.site_id AS siteId, f.level, f.name AS floor FROM units u JOIN floors f ON f.id = u.floor_id
				WHERE u.active = 1 ORDER BY f.level, u.name`,
			),
			db.prepare(
				`SELECT id, name, class FROM asset_types WHERE active = 1 ORDER BY class DESC, name`,
			),
			db.prepare(
				`SELECT json_extract(value_json, '$.value') AS v FROM settings
					WHERE key = 'kpi.hotspot_min_readings' ORDER BY version DESC LIMIT 1`,
			),
		]);
		const [
			weekly,
			heat,
			targets,
			hotspots,
			overdue,
			unsigned,
			progress,
			coverage,
			siteRows,
			unitRows,
			typeRows,
			minRow,
		] = results;

		const targetRows = rows<{
			key: string;
			unitId: string | null;
			target: number;
			isExample: number;
		}>(targets);
		const targetFor = (key: string) =>
			targetRows.find((t) => t.key === key && filters.unitId && t.unitId === filters.unitId) ??
			targetRows.find((t) => t.key === key && t.unitId === null);

		type Row = WeeklyCount & { metric: string };
		const weeklyRows = rows<Row>(weekly);
		const indicators = DAILY_KPIS.map((m) => {
			const target = targetFor(m.key);
			const series = indicatorSeries(
				weeklyRows.filter((r) => r.metric === m.key),
				period,
			);
			const targetValue = m.unit === "ratio" && target ? target.target / 1000 : null;
			return {
				key: m.key,
				label: m.label,
				unit: m.unit,
				higherIsBetter: m.higherIsBetter,
				formula: m.formula,
				...series,
				target: targetValue,
				targetIsExample: target ? target.isExample === 1 : false,
				meetsTarget: meetsTarget(series.value, targetValue, m.higherIsBetter),
			};
		});

		const firstPass = new Map(
			weeklyRows.filter((r) => r.metric === "atp_first_pass").map((r) => [r.week, r]),
		);
		const control = pChart(
			period.weeks.map((week) => ({
				label: week,
				conforming: firstPass.get(week)?.numerator ?? 0,
				total: firstPass.get(week)?.denominator ?? 0,
			})),
		);

		const unitsList = rows<{
			id: string;
			name: string;
			siteId: string;
			level: number;
			floor: string;
		}>(unitRows);
		const sitesList = rows<{ id: string; name: string }>(siteRows).filter(
			(s) => !scope.allowedSet || scope.allowedSet.has(s.id),
		);
		const siteName = new Map(sitesList.map((s) => [s.id, s.name]));
		const heatByUnit = new Map<string, Map<string, WeeklyCount>>();
		for (const r of rows<WeeklyCount & { unitId: string }>(heat)) {
			const m = heatByUnit.get(r.unitId) ?? new Map<string, WeeklyCount>();
			m.set(r.week, r);
			heatByUnit.set(r.unitId, m);
		}
		const heatmap = unitsList
			.filter((u) => heatByUnit.has(u.id))
			.map((u) => ({
				unitId: u.id,
				unit: u.name,
				site: siteName.get(u.siteId) ?? "",
				cells: period.weeks.map((week) => {
					const cell = heatByUnit.get(u.id)?.get(week);
					return cell
						? {
								p: cell.denominator ? cell.numerator / cell.denominator : null,
								n: cell.denominator,
							}
						: { p: null, n: 0 };
				}),
			}));

		const ov = (rows<Record<string, number | null>>(overdue)[0] ?? {}) as Record<
			string,
			number | null
		>;
		const buckets = OVERDUE_BUCKETS.map((b) => ({ key: b.key, label: b.label, n: ov[b.key] ?? 0 }));
		const unsignedRow = rows<{
			n: number;
			oldestHours: number | null;
			overThreshold: number | null;
		}>(unsigned)[0];
		const coverageRow = rows<{ total: number; covered: number | null }>(coverage)[0];
		const minValue = Number(rows<{ v: unknown }>(minRow)[0]?.v);

		return c.json({
			period: { weekCount: filters.weeks, ...period },
			freshness: { pendingBuckets: recompute.pending, generatedAt: nowIso },
			filters: {
				siteId: filters.siteId ?? null,
				unitId: filters.unitId ?? null,
				assetTypeId: filters.assetTypeId ?? null,
				heat: filters.heat,
				sites: sitesList,
				units: unitsList
					.filter((u) => siteName.has(u.siteId))
					.map(({ id: uid, name, siteId: s, floor }) => ({ id: uid, name, siteId: s, floor })),
				assetTypes: rows<{ id: string; name: string; class: string }>(typeRows),
				heatOptions: DAILY_KPIS.filter((k) => k.unit === "ratio").map((k) => ({
					key: k.key,
					label: k.label,
				})),
			},
			indicators,
			live: {
				overdue: { total: buckets.reduce((s, b) => s + b.n, 0), buckets },
				unsigned: {
					n: unsignedRow?.n ?? 0,
					oldestHours:
						unsignedRow?.oldestHours == null ? null : Math.floor(unsignedRow.oldestHours),
					overThreshold: unsignedRow?.overThreshold ?? 0,
				},
				coverage: {
					total: coverageRow?.total ?? 0,
					covered: coverageRow?.covered ?? 0,
					value: coverageRow?.total ? (coverageRow.covered ?? 0) / coverageRow.total : null,
					target: targetFor("coverage") ? (targetFor("coverage")?.target ?? 0) / 1000 : null,
					targetIsExample: targetFor("coverage")?.isExample === 1,
				},
			},
			month: {
				month: today.slice(0, 7),
				today,
				days: rows<{ date: string; scheduled: number; done: number }>(progress),
			},
			pChart: control,
			heatmap,
			hotspots: rows<{ surface: string; fails: number; n: number }>(hotspots).map((h) => ({
				...h,
				failRate: h.fails / h.n,
			})),
			hotspotMinReadings:
				Number.isInteger(minValue) && minValue > 0 ? minValue : HOTSPOT_MIN_READINGS_DEFAULT,
		});
	})
	/** Profundización: indicador → OD que lo componen, primero las que no cumplen. */
	.get("/drill", async (c) => {
		const parsed = DrillQuery.safeParse(c.req.query());
		if (!parsed.success) invalid(parsed.error.issues[0]?.message);
		const { metric, week, bucket } = parsed.data;
		const scope = await resolveScope(c, parsed.data);
		const { period, binds } = scope;
		const db = c.env.DB;
		const from = week ?? period.from;
		const to = week ? addDays(week, 6) : period.to;
		const nowIso = new Date().toISOString();
		const LIMIT = 200;
		const select = `w.id, w.code, w.status, w.scheduled_date AS scheduledDate, w.done_at AS doneAt, a.code AS assetCode, a.name AS assetName, u.name AS unitName`;

		const definition = KPI_BY_KEY.get(metric);
		if (definition?.source === "daily") {
			const sql = DAILY_METRIC_SQL[metric];
			if (!sql) invalid("Indicador no disponible.");
			const better = definition.higherIsBetter ? "ASC" : "DESC";
			const { results } = await db
				.prepare(
					`WITH ${orderFactsSql("range")},
					m AS (SELECT id, ${sql.num} AS num, ${sql.den} AS den FROM od)
					SELECT ${select}, m.num, m.den, COUNT(*) OVER () AS total
					FROM m JOIN work_orders w ON w.id = m.id JOIN assets a ON a.id = w.asset_id
					JOIN units u ON u.id = a.unit_id
					WHERE m.den > 0
					ORDER BY CAST(m.num AS REAL) / m.den ${better}, w.scheduled_date DESC LIMIT ${LIMIT}`,
				)
				.bind(from, to, ...binds)
				.all<Record<string, unknown> & { num: number; den: number; total: number }>();
			return c.json({
				metric,
				label: definition.label,
				formula: definition.formula,
				from,
				to,
				total: results[0]?.total ?? 0,
				items: results.map(({ total: _t, ...r }) => ({
					...r,
					meets: definition.higherIsBetter ? r.num >= r.den : r.num === 0,
					detail: `${r.num} de ${r.den}`,
				})),
			});
		}

		const q = (sql: string, ...extra: unknown[]) =>
			db
				.prepare(sql)
				.bind(...binds, ...extra)
				.all<Record<string, unknown>>();
		let result: { results: Array<Record<string, unknown>> };
		let label = "";
		if (metric === "overdue") {
			label = "Órdenes vencidas";
			const index = OVERDUE_BUCKETS.findIndex((x) => x.key === bucket);
			const max = OVERDUE_BUCKETS[index]?.maxDays ?? Number.POSITIVE_INFINITY;
			result = await q(
				`SELECT ${select}, ${DAYS_LATE} AS days
				${ORDER_FROM} WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status = 'scheduled' AND w.scheduled_date < ?5
				AND ${DAYS_LATE} > ?6 AND ${DAYS_LATE} <= ?7 ORDER BY w.scheduled_date LIMIT ${LIMIT}`,
				period.to,
				index > 0 ? (OVERDUE_BUCKETS[index - 1]?.maxDays ?? 0) : 0,
				Number.isFinite(max) ? max : 1e9,
			);
		} else if (metric === "signature_pending") {
			label = "Rondas sin firmar";
			result = await q(
				`SELECT ${select}, CAST(julianday(?5) - julianday(w.done_at) AS INTEGER) AS days
				${ORDER_FROM} WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status = 'done'
				ORDER BY w.done_at LIMIT ${LIMIT}`,
				nowIso,
			);
		} else {
			label = "Sin visita en el mes";
			result = await q(
				`WITH ${COVERAGE_CTE}
				SELECT id AS assetId, code AS assetCode, name AS assetName, unit AS unitName, NULLIF(last, '') AS lastVisit
				FROM cov WHERE NOT (${COVERED}) ORDER BY last LIMIT ${LIMIT}`,
				period.to.slice(0, 7),
			);
		}
		return c.json({
			metric,
			label,
			from,
			to,
			total: result.results.length,
			items: result.results.map((r) => ({ ...r, meets: false })),
		});
	})
	/** Plano esquemático en vivo de una sede: habitaciones por piso con su último estado y ATP. */
	.get("/floor-plan", async (c) => {
		const parsed = Filters.safeParse(c.req.query());
		if (!parsed.success) invalid(parsed.error.issues[0]?.message);
		const scope = await resolveScope(c, parsed.data);
		const siteId = scope.filters.siteId ?? scope.allowedSet?.values().next().value ?? null;
		const db = c.env.DB;
		const site = siteId
			? await db.prepare("SELECT id, name FROM sites WHERE id = ?").bind(siteId).first()
			: await db.prepare("SELECT id, name FROM sites ORDER BY name LIMIT 1").first();
		if (!site) return c.json({ site: null, floors: [] });
		const today = todayInBogota();
		const { results } = await db
			.prepare(
				`WITH last AS (
					SELECT w.id, w.asset_id, w.code, w.status, w.scheduled_date,
						ROW_NUMBER() OVER (PARTITION BY w.asset_id ORDER BY w.scheduled_date DESC, w.created_at DESC) AS rn
					FROM work_orders w JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id
					JOIN floors f ON f.id = u.floor_id
					WHERE f.site_id = ?1 AND a.class = 'room' AND w.staged = 0 AND w.status <> 'cancelled'
						AND w.scheduled_date <= ?2
				)
				SELECT f.level, f.name AS floor, u.id AS unitId, u.name AS unit, a.id AS assetId, a.code, a.name,
					a.isolation_flag AS isolation, l.id AS orderId, l.code AS orderCode, l.status, l.scheduled_date AS scheduledDate,
					(l.status = 'scheduled' AND l.scheduled_date < ?2) AS overdue,
					(SELECT CASE WHEN SUM(r.meets = 0 AND COALESCE(r.retest_meets, 0) = 0) > 0 THEN 'fail'
						WHEN COUNT(*) > 0 THEN 'pass' END
						FROM rounds o JOIN round_readings r ON r.round_id = o.id WHERE o.work_order_id = l.id) AS atp
				FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				LEFT JOIN last l ON l.asset_id = a.id AND l.rn = 1
				WHERE f.site_id = ?1 AND a.class = 'room' AND a.active = 1
				ORDER BY f.level, u.name, a.code`,
			)
			.bind(site.id, today)
			.all<{
				level: number;
				floor: string;
				unitId: string;
				unit: string;
				assetId: string;
				code: string;
				name: string;
				isolation: number;
				orderId: string | null;
				orderCode: string | null;
				status: string | null;
				scheduledDate: string | null;
				overdue: number | null;
				atp: string | null;
			}>();
		const floors: Array<{
			level: number;
			name: string;
			units: Array<{ id: string; name: string; rooms: unknown[] }>;
		}> = [];
		for (const r of results) {
			let floor = floors.at(-1);
			if (!floor || floor.level !== r.level) {
				floor = { level: r.level, name: r.floor, units: [] };
				floors.push(floor);
			}
			let unit = floor.units.at(-1);
			if (!unit || unit.id !== r.unitId) {
				unit = { id: r.unitId, name: r.unit, rooms: [] };
				floor.units.push(unit);
			}
			unit.rooms.push({
				assetId: r.assetId,
				code: r.code,
				name: r.name,
				isolation: r.isolation === 1,
				orderId: r.orderId,
				orderCode: r.orderCode,
				status: r.status,
				scheduledDate: r.scheduledDate,
				overdue: r.overdue === 1,
				atp: r.atp,
			});
		}
		const sites = (
			await db
				.prepare("SELECT id, name FROM sites ORDER BY name")
				.all<{ id: string; name: string }>()
		).results.filter((s) => !scope.allowedSet || scope.allowedSet.has(s.id));
		return c.json({ site, sites, floors, generatedAt: new Date().toISOString() });
	});
