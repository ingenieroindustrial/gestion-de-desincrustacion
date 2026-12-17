import { Hono } from "hono";
import { z } from "zod";
import { pChart } from "../../shared/kpi/p-chart.ts";
import {
	dashboardPeriod,
	indicatorSeries,
	PERIOD_WEEKS,
	type WeeklyCount,
} from "../../shared/kpi/period.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { ApiError } from "../http/problem.ts";
import { todayInBogota } from "./field.ts";

/** Indicadores del prototipo, en el orden del tablero. Todos salen de `kpi_daily`. */
export const DASHBOARD_METRICS = [
	{ key: "program_compliance", label: "Cumplimiento del programa", higherIsBetter: true },
	{ key: "timeliness", label: "Oportunidad", higherIsBetter: true },
	{ key: "atp_first_pass", label: "Conformidad ATP al primer intento", higherIsBetter: true },
	{ key: "checkpoint_pass", label: "Conformidad por punto", higherIsBetter: true },
	{ key: "rework_rate", label: "Tasa de reproceso", higherIsBetter: false },
] as const;

/** Si no está en `settings`: n mínimo de lecturas para entrar en puntos calientes (ejemplo configurable). */
const HOTSPOT_MIN_READINGS_DEFAULT = 20;

const DASHBOARD_ROLES = ["coordinator", "quality", "management", "admin"] as const;

const Query = z.object({
	weeks: z.coerce
		.number()
		.int()
		.refine((w) => (PERIOD_WEEKS as readonly number[]).includes(w), "Periodo no disponible.")
		.default(13),
	siteId: z.string().min(1).optional(),
	unitId: z.string().min(1).optional(),
});

const SCOPE = `JOIN units u ON u.id = k.unit_id JOIN floors f ON f.id = u.floor_id
	WHERE (?1 IS NULL OR f.site_id = ?1) AND (?2 IS NULL OR u.id = ?2)`;

/** Tablero de control: prototipo de la Fase 0 (§4.7). Todo se agrega en D1 con un solo lote. */
export const dashboardRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole(...DASHBOARD_ROLES))
	.get("/", async (c) => {
		const parsed = Query.safeParse(c.req.query());
		if (!parsed.success)
			throw new ApiError(
				422,
				"invalid_query",
				"Filtros no válidos",
				parsed.error.issues[0]?.message,
			);
		const { weeks } = parsed.data;
		let siteId = parsed.data.siteId ?? null;
		const unitId = parsed.data.unitId ?? null;

		// Alcance por sede: quien solo tiene roles de tablero en una sede no ve las demás.
		const grants = c
			.get("user")
			.roles.filter((g) => (DASHBOARD_ROLES as readonly string[]).includes(g.role));
		const allowedSites = grants.some((g) => g.siteId === null)
			? null
			: new Set(grants.map((g) => g.siteId as string));
		if (allowedSites) {
			if (siteId && !allowedSites.has(siteId))
				throw new ApiError(403, "forbidden", "No tiene permiso", "Su rol no incluye esta sede.");
			if (!siteId && allowedSites.size === 1) siteId = [...allowedSites][0] as string;
		}

		const period = dashboardPeriod(todayInBogota(), weeks);
		const nowIso = new Date().toISOString();
		const db = c.env.DB;
		const [weekly, heat, targets, minRow, hotspots, overdue, siteRows, unitRows] = await db.batch([
			db
				.prepare(
					`SELECT k.metric_key AS metric, date(k.date, 'weekday 0', '-6 days') AS week,
					SUM(k.numerator) AS numerator, SUM(k.denominator) AS denominator
				FROM kpi_daily k ${SCOPE} AND k.date BETWEEN ?3 AND ?4
				GROUP BY metric, week`,
				)
				.bind(siteId, unitId, period.previousFrom, period.to),
			db
				.prepare(
					`SELECT k.unit_id AS unitId, date(k.date, 'weekday 0', '-6 days') AS week,
					SUM(k.numerator) AS numerator, SUM(k.denominator) AS denominator
				FROM kpi_daily k ${SCOPE} AND k.metric_key = 'atp_first_pass' AND k.date BETWEEN ?3 AND ?4
				GROUP BY unitId, week`,
				)
				.bind(siteId, unitId, period.from, period.to),
			db
				.prepare(
					`SELECT kpi_key AS key, unit_id AS unitId, target_x1000 AS target, is_example AS isExample
				FROM kpi_targets WHERE valid_from <= ?1 ORDER BY valid_from DESC`,
				)
				.bind(nowIso),
			db.prepare(
				`SELECT value_json AS valueJson FROM settings WHERE key = 'kpi.hotspot_min_readings' ORDER BY version DESC LIMIT 1`,
			),
			db
				.prepare(
					`SELECT c.id AS checkpointId, c.name AS checkpoint, t.name AS assetType,
					SUM(r.band = 'fail') AS fails, COUNT(*) AS n
				FROM atp_readings r
				JOIN checkpoints c ON c.id = r.checkpoint_id
				JOIN work_orders w ON w.id = r.work_order_id
				JOIN assets a ON a.id = w.asset_id
				JOIN asset_types t ON t.id = a.asset_type_id
				JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				WHERE (?1 IS NULL OR f.site_id = ?1) AND (?2 IS NULL OR u.id = ?2) AND r.measured_at >= ?3
				GROUP BY c.id
				HAVING n >= COALESCE((SELECT json_extract(value_json, '$.value') FROM settings
					WHERE key = 'kpi.hotspot_min_readings' ORDER BY version DESC LIMIT 1), ?4)
				ORDER BY CAST(fails AS REAL) / n DESC, n DESC LIMIT 10`,
				)
				.bind(siteId, unitId, `${period.from}T05:00:00.000Z`, HOTSPOT_MIN_READINGS_DEFAULT),
			db
				.prepare(
					`SELECT
					SUM((julianday(?3) - julianday(w.window_end)) * 24 <= 24) AS d0,
					SUM((julianday(?3) - julianday(w.window_end)) * 24 > 24 AND (julianday(?3) - julianday(w.window_end)) * 24 <= 72) AS d1,
					SUM((julianday(?3) - julianday(w.window_end)) * 24 > 72) AS d3
				FROM work_orders w JOIN assets a ON a.id = w.asset_id
				JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				WHERE (?1 IS NULL OR f.site_id = ?1) AND (?2 IS NULL OR u.id = ?2)
					AND w.status NOT IN ('closed', 'cancelled') AND w.staged = 0 AND w.window_end < ?3`,
				)
				.bind(siteId, unitId, nowIso),
			db.prepare(`SELECT id, name FROM sites ORDER BY name`),
			db.prepare(
				`SELECT u.id, u.name, f.site_id AS siteId, f.level FROM units u JOIN floors f ON f.id = u.floor_id
			WHERE u.active = 1 ORDER BY f.level, u.name`,
			),
		]);

		// El n mínimo viene de la configuración (la consulta ya lo aplica); aquí solo se informa.
		let minReadings = HOTSPOT_MIN_READINGS_DEFAULT;
		const minJson = (minRow?.results[0] as { valueJson?: string } | undefined)?.valueJson;
		if (minJson) {
			const value = (JSON.parse(minJson) as { value?: unknown }).value;
			if (typeof value === "number" && Number.isInteger(value) && value > 0) minReadings = value;
		}

		type Row = WeeklyCount & { metric: string };
		const weeklyRows = (weekly?.results ?? []) as Row[];
		const targetRows = (targets?.results ?? []) as Array<{
			key: string;
			unitId: string | null;
			target: number;
			isExample: number;
		}>;
		const targetFor = (key: string) =>
			targetRows.find((t) => t.key === key && unitId !== null && t.unitId === unitId) ??
			targetRows.find((t) => t.key === key && t.unitId === null);

		const indicators = DASHBOARD_METRICS.map((m) => {
			const target = targetFor(m.key);
			return {
				...m,
				...indicatorSeries(
					weeklyRows.filter((r) => r.metric === m.key),
					period,
				),
				target: target ? target.target / 1000 : null,
				targetIsExample: target ? target.isExample === 1 : false,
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

		const unitsList = (unitRows?.results ?? []) as Array<{
			id: string;
			name: string;
			siteId: string;
			level: number;
		}>;
		const sitesList = ((siteRows?.results ?? []) as Array<{ id: string; name: string }>).filter(
			(s) => !allowedSites || allowedSites.has(s.id),
		);
		const siteName = new Map(sitesList.map((s) => [s.id, s.name]));
		const heatRows = (heat?.results ?? []) as Array<WeeklyCount & { unitId: string }>;
		const heatByUnit = new Map<string, Map<string, WeeklyCount>>();
		for (const r of heatRows) {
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

		const overdueRow = (overdue?.results[0] ?? {}) as {
			d0: number | null;
			d1: number | null;
			d3: number | null;
		};
		const buckets = {
			"0-24h": overdueRow.d0 ?? 0,
			"1-3d": overdueRow.d1 ?? 0,
			">3d": overdueRow.d3 ?? 0,
		};

		return c.json({
			period: { weekCount: weeks, ...period },
			filters: {
				siteId,
				unitId,
				sites: sitesList,
				units: unitsList
					.filter((u) => siteName.has(u.siteId))
					.map(({ id, name, siteId: s }) => ({ id, name, siteId: s })),
			},
			indicators,
			pChart: control,
			heatmap,
			hotspots: (
				(hotspots?.results ?? []) as Array<{
					checkpointId: string;
					checkpoint: string;
					assetType: string;
					fails: number;
					n: number;
				}>
			).map((h) => ({ ...h, failRate: h.fails / h.n })),
			hotspotMinReadings: minReadings,
			overdue: { total: buckets["0-24h"] + buckets["1-3d"] + buckets[">3d"], buckets },
		});
	});
