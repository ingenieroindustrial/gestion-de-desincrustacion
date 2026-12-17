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
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { ApiError } from "../http/problem.ts";
import { recomputeDirtyKpis, REQUEST_RECOMPUTE_LIMIT } from "../jobs/kpi.ts";
import { sitesInScope } from "./catalog.ts";
import { todayInBogota } from "./field.ts";

export const DASHBOARD_ROLES = ["coordinator", "quality", "management", "admin"] as const;

/** Si no está en `settings`: n mínimo de lecturas para entrar en puntos calientes (ejemplo configurable). */
const HOTSPOT_MIN_READINGS_DEFAULT = 20;
const OPEN = "('scheduled', 'assigned', 'in_progress', 'pending_atp', 'rework')";
const RATIO_DAILY = DAILY_KPIS.filter((k) => k.unit === "ratio").map((k) => k.key);
const LIVE_DRILLS = [
	"overdue",
	"signature_pending",
	"unfit_open",
	"coverage",
	"cycle_hours",
] as const;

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
	crewId: id,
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
	/** `?3`…`?7` de `RANGE_FILTER_SQL`, en orden. */
	binds: [string | null, string | null, string | null, string | null, string | null];
}

/** Valida filtros y alcance por sede (siempre en el servidor). */
async function resolveScope(c: Context<AppEnv>, raw: FilterInput): Promise<Scope> {
	const allowedSet = await sitesInScope(c.env.DB, c.get("user"), [...DASHBOARD_ROLES]);
	let siteId = raw.siteId ?? null;
	if (allowedSet) {
		if (siteId && !allowedSet.has(siteId))
			throw new ApiError(403, "forbidden", "No tiene permiso", "Su rol no incluye esta sede.");
		if (!siteId && allowedSet.size === 1) siteId = [...allowedSet][0] as string;
	}
	const allowed = allowedSet ? JSON.stringify([...allowedSet]) : null;
	return {
		filters: { ...raw, siteId: siteId ?? undefined },
		period: dashboardPeriod(todayInBogota(), raw.weeks),
		allowed,
		allowedSet,
		binds: [allowed, siteId, raw.unitId ?? null, raw.assetTypeId ?? null, raw.crewId ?? null],
	};
}

/** Filtro común sobre OD con `a` (activo), `u` (servicio) y `f` (piso); `?1`…`?5`. */
const ORDER_SCOPE = `(?1 IS NULL OR f.site_id IN (SELECT value FROM json_each(?1)))
	AND (?2 IS NULL OR f.site_id = ?2) AND (?3 IS NULL OR a.unit_id = ?3)
	AND (?4 IS NULL OR a.asset_type_id = ?4) AND (?5 IS NULL OR w.crew_id = ?5)`;
const ORDER_FROM = `FROM work_orders w JOIN assets a ON a.id = w.asset_id
	JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id`;
/** Lo mismo sobre `kpi_daily k`. */
const DAILY_SCOPE = `FROM kpi_daily k JOIN units u ON u.id = k.unit_id JOIN floors f ON f.id = u.floor_id
	WHERE (?1 IS NULL OR f.site_id IN (SELECT value FROM json_each(?1)))
	AND (?2 IS NULL OR f.site_id = ?2) AND (?3 IS NULL OR k.unit_id = ?3)
	AND (?4 IS NULL OR k.asset_type_id = ?4) AND (?5 IS NULL OR k.crew_id = ?5)`;
const setting = (key: string, fallback: number) =>
	`COALESCE((SELECT json_extract(value_json, '$.value') FROM settings WHERE key = '${key}' ORDER BY version DESC LIMIT 1), ${fallback})`;
/** Horas desde el registro de la ejecución hasta el cierre (no se mide la duración de la ejecución, ADR 0024). */
const CYCLE_HOURS = `(julianday(w.closed_at) - julianday((SELECT MIN(e.captured_at) FROM executions e WHERE e.work_order_id = w.id))) * 24`;
/** Cobertura: activos con frecuencia vigente y su última desincrustación cerrada (OD propia o la de su habitación). */
const COVERAGE_CTE = `fr AS (
	SELECT asset_type_id, unit_id, every_days FROM frequency_rules r
	WHERE effective_from <= ?6 AND version = (SELECT MAX(version) FROM frequency_rules r2
		WHERE r2.asset_type_id = r.asset_type_id AND r2.unit_id = r.unit_id AND r2.effective_from <= ?6)
),
cov AS (
	SELECT a.id, a.code, a.name, u.name AS unit, COALESCE(fu.every_days, fg.every_days) AS every,
		MAX(
			COALESCE((SELECT MAX(w.scheduled_date) FROM work_orders w WHERE w.asset_id = a.id AND w.status = 'closed'), ''),
			COALESCE((SELECT MAX(w.scheduled_date) FROM equipment_checks e JOIN work_orders w ON w.id = e.work_order_id
				WHERE e.asset_id = a.id AND w.status = 'closed'), '')
		) AS last
	FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
	LEFT JOIN fr fu ON fu.asset_type_id = a.asset_type_id AND fu.unit_id = a.unit_id
	LEFT JOIN fr fg ON fg.asset_type_id = a.asset_type_id AND fg.unit_id = ''
	WHERE a.active = 1 AND a.status = 'active'
		AND (?1 IS NULL OR f.site_id IN (SELECT value FROM json_each(?1)))
		AND (?2 IS NULL OR f.site_id = ?2) AND (?3 IS NULL OR a.unit_id = ?3)
		AND (?4 IS NULL OR a.asset_type_id = ?4)
)`;

type Rows<T> = { results: T[] } | undefined;
const rows = <T>(r: unknown) => ((r as Rows<T>)?.results ?? []) as T[];

export const dashboardRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole(...DASHBOARD_ROLES))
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
		const fromIso = `${period.from}T05:00:00.000Z`;
		const toIso = `${addDays(period.to, 1)}T05:00:00.000Z`;

		const q = (sql: string, ...extra: unknown[]) => db.prepare(sql).bind(...binds, ...extra);
		const results = await db.batch([
			q(
				`SELECT k.metric_key AS metric, date(k.date, 'weekday 0', '-6 days') AS week,
					SUM(k.numerator) AS numerator, SUM(k.denominator) AS denominator
				${DAILY_SCOPE} AND k.date BETWEEN ?6 AND ?7 GROUP BY metric, week`,
				period.previousFrom,
				period.to,
			),
			q(
				`SELECT k.unit_id AS unitId, date(k.date, 'weekday 0', '-6 days') AS week,
					SUM(k.numerator) AS numerator, SUM(k.denominator) AS denominator
				${DAILY_SCOPE} AND k.metric_key = ?6 AND k.date BETWEEN ?7 AND ?8 GROUP BY unitId, week`,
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
			q(
				`SELECT c.id AS checkpointId, c.name AS checkpoint, t.name AS assetType,
					SUM(r.band = 'fail') AS fails, COUNT(*) AS n
				FROM atp_readings r JOIN checkpoints c ON c.id = r.checkpoint_id
				JOIN work_orders w ON w.id = r.work_order_id JOIN assets a ON a.id = w.asset_id
				JOIN asset_types t ON t.id = a.asset_type_id
				JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				WHERE ${ORDER_SCOPE} AND r.measured_at >= ?6 AND r.measured_at < ?7
				GROUP BY c.id HAVING n >= ${setting("kpi.hotspot_min_readings", HOTSPOT_MIN_READINGS_DEFAULT)}
				ORDER BY CAST(fails AS REAL) / n DESC, n DESC LIMIT 10`,
				fromIso,
				toIso,
			),
			q(
				`SELECT
					SUM((julianday(?6) - julianday(w.window_end)) * 24 < 24) AS lt24h,
					SUM((julianday(?6) - julianday(w.window_end)) * 24 >= 24 AND (julianday(?6) - julianday(w.window_end)) * 24 < 72) AS d1to3,
					SUM((julianday(?6) - julianday(w.window_end)) * 24 >= 72) AS gt3d
				${ORDER_FROM} WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status IN ${OPEN} AND w.window_end < ?6`,
				nowIso,
			),
			// Firmas pendientes y equipos no aptos abiertos, con su antigüedad.
			q(
				`SELECT w.status AS status, COUNT(*) AS n,
					MAX((julianday(?6) - julianday(w.updated_at)) * 24) AS oldestHours,
					SUM((julianday(?6) - julianday(w.updated_at)) * 24 >= CASE w.status
						WHEN 'unfit' THEN ${setting("alerts.unfit_open_hours", 24)}
						ELSE ${setting("alerts.signature_pending_hours", 24)} END) AS overThreshold
				${ORDER_FROM} WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status IN ('pending_handover', 'unfit', 'escalated')
				GROUP BY w.status`,
				nowIso,
			),
			// Tiempo de ciclo: mediana y P90 en D1 con funciones de ventana.
			q(
				`WITH h AS (SELECT ${CYCLE_HOURS} AS hours ${ORDER_FROM}
					WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status = 'closed' AND w.scheduled_date BETWEEN ?6 AND ?7),
				r AS (SELECT hours, ROW_NUMBER() OVER (ORDER BY hours) AS rn, COUNT(*) OVER () AS n FROM h WHERE hours IS NOT NULL)
				SELECT MAX(n) AS n,
					MAX(CASE WHEN rn = MAX(1, CAST((n + 1) / 2 AS INTEGER)) THEN hours END) AS median,
					MAX(CASE WHEN rn = MAX(1, CAST(0.9 * n + 0.999999 AS INTEGER)) THEN hours END) AS p90
				FROM r`,
				period.from,
				period.to,
			),
			// RLU por modelo de luminómetro: nunca se mezclan marcas (§4.7).
			q(
				`WITH x AS (SELECT l.model AS model, r.rlu
					FROM atp_readings r JOIN luminometers l ON l.id = r.luminometer_id
					JOIN work_orders w ON w.id = r.work_order_id JOIN assets a ON a.id = w.asset_id
					JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
					WHERE ${ORDER_SCOPE} AND r.measured_at >= ?6 AND r.measured_at < ?7),
				r AS (SELECT model, rlu, ROW_NUMBER() OVER (PARTITION BY model ORDER BY rlu) AS rn,
					COUNT(*) OVER (PARTITION BY model) AS n FROM x)
				SELECT model, MAX(n) AS n,
					MAX(CASE WHEN rn = MAX(1, CAST((n + 1) / 2 AS INTEGER)) THEN rlu END) AS median,
					MAX(CASE WHEN rn = MAX(1, CAST(0.9 * n + 0.999999 AS INTEGER)) THEN rlu END) AS p90
				FROM r GROUP BY model ORDER BY n DESC`,
				fromIso,
				toIso,
			),
			q(
				`WITH ${COVERAGE_CTE}
				SELECT COUNT(*) AS total, SUM(last <> '' AND last >= date(?6, '-' || every || ' days')) AS covered
				FROM cov WHERE every IS NOT NULL`,
				period.to,
			),
			// Pareto de novedades por motivo.
			q(
				`SELECT i.reason_code AS code, MAX(i.reason_label) AS label, COUNT(*) AS n
				FROM issues i JOIN work_orders w ON w.id = i.work_order_id ${ORDER_FROM.replace("FROM work_orders w", "")}
				WHERE ${ORDER_SCOPE} AND w.scheduled_date BETWEEN ?6 AND ?7
				GROUP BY i.reason_code ORDER BY n DESC`,
				period.from,
				period.to,
			),
			q(
				`SELECT COUNT(*) AS n FROM nonconformity_acceptances x JOIN work_orders w ON w.id = x.work_order_id
				${ORDER_FROM.replace("FROM work_orders w", "")}
				WHERE ${ORDER_SCOPE} AND x.accepted_at >= ?6 AND x.accepted_at < ?7`,
				fromIso,
				toIso,
			),
			db.prepare(`SELECT id, name FROM sites ORDER BY name`),
			db.prepare(
				`SELECT u.id, u.name, f.site_id AS siteId, f.level, f.name AS floor FROM units u JOIN floors f ON f.id = u.floor_id
				WHERE u.active = 1 ORDER BY f.level, u.name`,
			),
			db.prepare(
				`SELECT id, name, class FROM asset_types WHERE active = 1 ORDER BY class DESC, name`,
			),
			db.prepare(`SELECT id, name, site_id AS siteId FROM crews WHERE active = 1 ORDER BY name`),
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
			pending,
			cycle,
			rlu,
			coverage,
			issues,
			accepted,
			siteRows,
			unitRows,
			typeRows,
			crewRows,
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
		const pendingRows = rows<{
			status: string;
			n: number;
			oldestHours: number;
			overThreshold: number;
		}>(pending);
		const pendingOf = (status: string) => {
			const r = pendingRows.find((p) => p.status === status);
			return {
				n: r?.n ?? 0,
				oldestHours: r ? Math.floor(r.oldestHours) : null,
				overThreshold: r?.overThreshold ?? 0,
			};
		};
		const cycleRow = rows<{ n: number | null; median: number | null; p90: number | null }>(
			cycle,
		)[0];
		const coverageRow = rows<{ total: number; covered: number | null }>(coverage)[0];
		const issueRows = rows<{ code: string; label: string; n: number }>(issues);
		const issueTotal = issueRows.reduce((s, r) => s + r.n, 0);
		let cumulative = 0;
		const minValue = Number(rows<{ v: unknown }>(minRow)[0]?.v);

		return c.json({
			period: { weekCount: filters.weeks, ...period },
			freshness: { pendingBuckets: recompute.pending, generatedAt: nowIso },
			filters: {
				siteId: filters.siteId ?? null,
				unitId: filters.unitId ?? null,
				assetTypeId: filters.assetTypeId ?? null,
				crewId: filters.crewId ?? null,
				heat: filters.heat,
				sites: sitesList,
				units: unitsList
					.filter((u) => siteName.has(u.siteId))
					.map(({ id: uid, name, siteId: s, floor }) => ({ id: uid, name, siteId: s, floor })),
				assetTypes: rows<{ id: string; name: string; class: string }>(typeRows),
				crews: rows<{ id: string; name: string; siteId: string }>(crewRows).filter((cr) =>
					siteName.has(cr.siteId),
				),
				heatOptions: DAILY_KPIS.filter((k) => k.unit === "ratio").map((k) => ({
					key: k.key,
					label: k.label,
				})),
			},
			indicators,
			live: {
				overdue: { total: buckets.reduce((s, b) => s + b.n, 0), buckets },
				signaturePending: pendingOf("pending_handover"),
				unfitOpen: pendingOf("unfit"),
				escalated: pendingOf("escalated"),
				cycleHours: {
					n: cycleRow?.n ?? 0,
					median: cycleRow?.median ?? null,
					p90: cycleRow?.p90 ?? null,
				},
				coverage: {
					total: coverageRow?.total ?? 0,
					covered: coverageRow?.covered ?? 0,
					value: coverageRow?.total ? (coverageRow.covered ?? 0) / coverageRow.total : null,
					target: targetFor("coverage") ? (targetFor("coverage")?.target ?? 0) / 1000 : null,
					targetIsExample: targetFor("coverage")?.isExample === 1,
				},
				acceptedNonconformities: rows<{ n: number }>(accepted)[0]?.n ?? 0,
			},
			rluByModel: rows<{ model: string; n: number; median: number; p90: number }>(rlu),
			pChart: control,
			heatmap,
			issuesPareto: issueRows.map((r) => {
				cumulative += r.n;
				return { ...r, share: r.n / issueTotal, cumulative: cumulative / issueTotal };
			}),
			hotspots: rows<{
				checkpointId: string;
				checkpoint: string;
				assetType: string;
				fails: number;
				n: number;
			}>(hotspots).map((h) => ({ ...h, failRate: h.fails / h.n })),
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
		const select = `w.id, w.code, w.status, w.scheduled_date AS scheduledDate, w.window_end AS windowEnd,
			w.closed_at AS closedAt, a.code AS assetCode, a.name AS assetName, u.name AS unitName`;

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
					meets: definition.higherIsBetter
						? r.num >= r.den
						: definition.unit === "average"
							? r.num <= r.den
							: r.num === 0,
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
			label = "Órdenes vencidas abiertas";
			const b = OVERDUE_BUCKETS.find((x) => x.key === bucket);
			const idx = b ? OVERDUE_BUCKETS.indexOf(b) : -1;
			const min = idx > 0 ? (OVERDUE_BUCKETS[idx - 1]?.maxHours ?? 0) : 0;
			const max = b && Number.isFinite(b.maxHours) ? b.maxHours : 1e9;
			result = await q(
				`SELECT ${select}, CAST((julianday(?6) - julianday(w.window_end)) * 24 AS INTEGER) AS hours
				${ORDER_FROM} WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status IN ${OPEN} AND w.window_end < ?6
				AND (julianday(?6) - julianday(w.window_end)) * 24 >= ?7 AND (julianday(?6) - julianday(w.window_end)) * 24 < ?8
				ORDER BY w.window_end LIMIT ${LIMIT}`,
				nowIso,
				b ? min : 0,
				b ? max : 1e9,
			);
		} else if (metric === "signature_pending" || metric === "unfit_open") {
			label =
				metric === "unfit_open" ? "Equipos no aptos abiertos" : "Firmas de entrega pendientes";
			result = await q(
				`SELECT ${select}, CAST((julianday(?6) - julianday(w.updated_at)) * 24 AS INTEGER) AS hours
				${ORDER_FROM} WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status = ?7
				ORDER BY w.updated_at LIMIT ${LIMIT}`,
				nowIso,
				metric === "unfit_open" ? "unfit" : "pending_handover",
			);
		} else if (metric === "cycle_hours") {
			label = "Tiempo de ciclo de las órdenes cerradas";
			result = await q(
				`SELECT ${select}, ROUND(${CYCLE_HOURS}, 1) AS hours ${ORDER_FROM}
				WHERE ${ORDER_SCOPE} AND w.staged = 0 AND w.status = 'closed' AND w.scheduled_date BETWEEN ?6 AND ?7
				ORDER BY hours DESC LIMIT ${LIMIT}`,
				from,
				to,
			);
		} else {
			label = "Activos sin desincrustación vigente";
			result = await db
				.prepare(
					`WITH ${COVERAGE_CTE}
					SELECT id AS assetId, code AS assetCode, name AS assetName, unit AS unitName, every AS everyDays,
						NULLIF(last, '') AS lastClosed
					FROM cov WHERE every IS NOT NULL AND (last = '' OR last < date(?6, '-' || every || ' days'))
					ORDER BY last LIMIT ${LIMIT}`,
				)
				.bind(...binds.slice(0, 4), null, period.to)
				.all<Record<string, unknown>>();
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
					SELECT w.id, w.asset_id, w.code, w.status, w.scheduled_date, w.window_end, w.attempt,
						ROW_NUMBER() OVER (PARTITION BY w.asset_id ORDER BY w.scheduled_date DESC, w.created_at DESC) AS rn
					FROM work_orders w JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id
					JOIN floors f ON f.id = u.floor_id
					WHERE f.site_id = ?1 AND a.class = 'room' AND w.staged = 0 AND w.status <> 'cancelled'
						AND w.scheduled_date <= ?2
				)
				SELECT f.level, f.name AS floor, u.id AS unitId, u.name AS unit, a.id AS assetId, a.code, a.name,
					a.isolation_flag AS isolation, l.id AS orderId, l.code AS orderCode, l.status, l.scheduled_date AS scheduledDate,
					(l.status IN ${OPEN} AND l.window_end < ?3) AS overdue,
					(SELECT CASE WHEN SUM(r.band = 'fail') > 0 THEN 'fail' WHEN SUM(r.band = 'caution') > 0 THEN 'caution'
						WHEN COUNT(*) > 0 THEN 'pass' END
						FROM atp_readings r WHERE r.work_order_id = l.id AND r.attempt = l.attempt) AS atp
				FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				LEFT JOIN last l ON l.asset_id = a.id AND l.rn = 1
				WHERE f.site_id = ?1 AND a.class = 'room' AND a.active = 1
				ORDER BY f.level, u.name, a.code`,
			)
			.bind(site.id, today, new Date().toISOString())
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
	})
	/** Distribución de RLU por punto de control y modelo (escala logarítmica en el cliente). */
	.get("/rlu-distribution", async (c) => {
		const parsed = Filters.safeParse(c.req.query());
		if (!parsed.success) invalid(parsed.error.issues[0]?.message);
		const scope = await resolveScope(c, parsed.data);
		const { period, binds } = scope;
		const { results } = await c.env.DB.prepare(
			`WITH x AS (SELECT r.checkpoint_id AS cp, l.model AS model, l.model AS rawModel, r.rlu
				FROM atp_readings r JOIN luminometers l ON l.id = r.luminometer_id
				JOIN work_orders w ON w.id = r.work_order_id JOIN assets a ON a.id = w.asset_id
				JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				WHERE ${ORDER_SCOPE} AND r.measured_at >= ?6 AND r.measured_at < ?7),
			top AS (SELECT cp, model FROM x GROUP BY cp, model ORDER BY COUNT(*) DESC LIMIT 12),
			r AS (SELECT x.cp, x.model, x.rawModel, x.rlu,
				ROW_NUMBER() OVER (PARTITION BY x.cp, x.model ORDER BY x.rlu) AS rn,
				COUNT(*) OVER (PARTITION BY x.cp, x.model) AS n
				FROM x JOIN top USING (cp, model)),
			g AS (SELECT r.cp AS checkpointId, c.name AS checkpoint, c.surface_category AS surface, r.model,
				MIN(r.rawModel) AS rawModel, MAX(r.n) AS n, MIN(r.rlu) AS min, MAX(r.rlu) AS max,
				MAX(CASE WHEN r.rn = MAX(1, CAST(0.1 * r.n + 0.999999 AS INTEGER)) THEN r.rlu END) AS p10,
				MAX(CASE WHEN r.rn = MAX(1, CAST(0.25 * r.n + 0.999999 AS INTEGER)) THEN r.rlu END) AS p25,
				MAX(CASE WHEN r.rn = MAX(1, CAST((r.n + 1) / 2 AS INTEGER)) THEN r.rlu END) AS p50,
				MAX(CASE WHEN r.rn = MAX(1, CAST(0.75 * r.n + 0.999999 AS INTEGER)) THEN r.rlu END) AS p75,
				MAX(CASE WHEN r.rn = MAX(1, CAST(0.9 * r.n + 0.999999 AS INTEGER)) THEN r.rlu END) AS p90
				FROM r JOIN checkpoints c ON c.id = r.cp GROUP BY r.cp, r.model)
			SELECT checkpointId, checkpoint, surface, model, n, min, max, p10, p25, p50, p75, p90,
				(SELECT pass_max FROM threshold_sets t WHERE t.luminometer_model = g.rawModel
					AND t.surface_category = g.surface ORDER BY version DESC LIMIT 1) AS passMax,
				(SELECT caution_max FROM threshold_sets t WHERE t.luminometer_model = g.rawModel
					AND t.surface_category = g.surface ORDER BY version DESC LIMIT 1) AS cautionMax
			FROM g ORDER BY n DESC`,
		)
			.bind(...binds, `${period.from}T05:00:00.000Z`, `${addDays(period.to, 1)}T05:00:00.000Z`)
			.all();
		return c.json({ items: results });
	});
