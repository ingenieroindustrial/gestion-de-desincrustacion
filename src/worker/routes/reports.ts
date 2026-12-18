import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { DAILY_KPIS, meetsTarget } from "../../shared/kpi/definitions.ts";
import { addDays } from "../../shared/kpi/period.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import { audit } from "../audit.ts";
import type { AppEnv } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { sitesInScope } from "./catalog.ts";
import { DASHBOARD_ROLES } from "./dashboard.ts";

const NOTE_ROLES = ["coordinator", "quality", "admin"] as const;
const EXPORT_PAGE = 2000;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.");
const id = z.string().min(1).max(64).optional();

const MonthQuery = z.object({
	month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mes no válido."),
	siteId: id,
});
const RangeQuery = z
	.object({ from: date, to: date, siteId: id, unitId: id, after: z.string().max(80).optional() })
	.refine((q) => q.from <= q.to, "La fecha inicial debe ser anterior a la final.")
	.refine((q) => q.to <= addDays(q.from, 400), "El rango máximo es de 13 meses.");
const NoteBody = z.object({
	month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
	siteId: z.string().min(1).max(64).nullable().optional(),
	body: z.string().trim().min(3, "Escriba la acción de mejora.").max(2000),
});

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
	const parsed = schema.safeParse(input);
	if (!parsed.success)
		throw new ApiError(422, "invalid_query", "Filtros no válidos", parsed.error.issues[0]?.message);
	return parsed.data;
}

async function scopeOf(c: Context<AppEnv>, siteId: string | undefined) {
	const allowed = await sitesInScope(c.env.DB, c.get("user"), [...DASHBOARD_ROLES]);
	if (allowed && siteId && !allowed.has(siteId))
		throw new ApiError(403, "forbidden", "No tiene permiso", "Su rol no incluye esta sede.");
	return { allowed: allowed ? JSON.stringify([...allowed]) : null, siteId: siteId ?? null };
}

function monthRange(month: string) {
	const from = `${month}-01`;
	const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1));
	const to = addDays(next.toISOString().slice(0, 10), -1);
	const prev = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1));
	const prevFrom = prev.toISOString().slice(0, 10);
	return { from, to, prevFrom, prevTo: addDays(from, -1) };
}

const SITE_FILTER = `(?1 IS NULL OR f.site_id IN (SELECT value FROM json_each(?1))) AND (?2 IS NULL OR f.site_id = ?2)`;
const ORDER_JOIN = `JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id`;
const bogota = (d: string) => `${d}T05:00:00.000Z`;

/** Informe mensual al Comité de Infecciones y exportaciones (§4.7). */
export const reportRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole(...DASHBOARD_ROLES))
	.get("/monthly", async (c) => {
		const { month, siteId } = parse(MonthQuery, c.req.query());
		const scope = await scopeOf(c, siteId);
		const r = monthRange(month);
		const db = c.env.DB;
		const q = (sql: string, ...extra: unknown[]) =>
			db.prepare(sql).bind(scope.allowed, scope.siteId, ...extra);
		const [totals, byUnit, issues, hotspots, accepted, cycle, notes, targets, site, sites] =
			await db.batch([
				q(
					`SELECT k.metric_key AS metric, k.date >= ?3 AS current, SUM(k.numerator) AS num, SUM(k.denominator) AS den
					FROM kpi_daily k JOIN units u ON u.id = k.unit_id JOIN floors f ON f.id = u.floor_id
					WHERE ${SITE_FILTER} AND k.date BETWEEN ?4 AND ?5 GROUP BY metric, current`,
					r.from,
					r.prevFrom,
					r.to,
				),
				q(
					`SELECT u.id AS unitId, u.name AS unit, f.name AS floor, k.metric_key AS metric,
						SUM(k.numerator) AS num, SUM(k.denominator) AS den
					FROM kpi_daily k JOIN units u ON u.id = k.unit_id JOIN floors f ON f.id = u.floor_id
					WHERE ${SITE_FILTER} AND k.date BETWEEN ?3 AND ?4
					GROUP BY u.id, k.metric_key ORDER BY f.level, u.name`,
					r.from,
					r.to,
				),
				q(
					`SELECT i.reason_label AS label, COUNT(*) AS n FROM issues i JOIN work_orders w ON w.id = i.work_order_id
					${ORDER_JOIN} WHERE ${SITE_FILTER} AND w.scheduled_date BETWEEN ?3 AND ?4
					GROUP BY i.reason_code ORDER BY n DESC`,
					r.from,
					r.to,
				),
				q(
					`SELECT c.name AS checkpoint, t.name AS assetType, SUM(x.band = 'fail') AS fails, COUNT(*) AS n
					FROM atp_readings x JOIN checkpoints c ON c.id = x.checkpoint_id
					JOIN work_orders w ON w.id = x.work_order_id ${ORDER_JOIN}
					JOIN asset_types t ON t.id = a.asset_type_id
					WHERE ${SITE_FILTER} AND x.measured_at >= ?3 AND x.measured_at < ?4
					GROUP BY c.id HAVING n >= 10 ORDER BY CAST(fails AS REAL) / n DESC LIMIT 10`,
					bogota(r.from),
					bogota(addDays(r.to, 1)),
				),
				q(
					`SELECT w.id, w.code, a.name AS asset, u.name AS unit, n.justification, n.accepted_at AS acceptedAt
					FROM nonconformity_acceptances n JOIN work_orders w ON w.id = n.work_order_id ${ORDER_JOIN}
					WHERE ${SITE_FILTER} AND n.accepted_at >= ?3 AND n.accepted_at < ?4 ORDER BY n.accepted_at`,
					bogota(r.from),
					bogota(addDays(r.to, 1)),
				),
				q(
					`WITH h AS (SELECT (julianday(w.closed_at) - julianday((SELECT MIN(e.captured_at) FROM executions e
						WHERE e.work_order_id = w.id))) * 24 AS hours
						FROM work_orders w ${ORDER_JOIN}
						WHERE ${SITE_FILTER} AND w.staged = 0 AND w.status = 'closed' AND w.scheduled_date BETWEEN ?3 AND ?4),
					x AS (SELECT hours, ROW_NUMBER() OVER (ORDER BY hours) AS rn, COUNT(*) OVER () AS n FROM h WHERE hours IS NOT NULL)
					SELECT MAX(n) AS n, MAX(CASE WHEN rn = MAX(1, CAST((n + 1) / 2 AS INTEGER)) THEN hours END) AS median FROM x`,
					r.from,
					r.to,
				),
				db
					.prepare(
						`SELECT n.id, n.body, n.created_at AS createdAt, us.full_name AS author
						FROM report_notes n JOIN users us ON us.id = n.author_id
						WHERE n.period = ?1 AND (n.site_id IS ?2) ORDER BY n.created_at`,
					)
					.bind(month, scope.siteId),
				db
					.prepare(
						`SELECT kpi_key AS key, target_x1000 AS target, is_example AS isExample FROM kpi_targets
						WHERE unit_id IS NULL AND valid_from <= ?1 ORDER BY valid_from DESC`,
					)
					.bind(bogota(addDays(r.to, 1))),
				db.prepare("SELECT name FROM sites WHERE id = ?").bind(scope.siteId),
				db
					.prepare(
						"SELECT id, name FROM sites WHERE ?1 IS NULL OR id IN (SELECT value FROM json_each(?1)) ORDER BY name",
					)
					.bind(scope.allowed),
			]);
		type Sum = { metric: string; current?: number; num: number; den: number };
		const totalRows = (totals?.results ?? []) as Sum[];
		const targetRows = (targets?.results ?? []) as Array<{
			key: string;
			target: number;
			isExample: number;
		}>;
		const value = (rows: Sum[], key: string) => {
			const row = rows.find((x) => x.metric === key);
			return row && row.den > 0 ? { value: row.num / row.den, num: row.num, den: row.den } : null;
		};
		const indicators = DAILY_KPIS.map((k) => {
			const current = value(
				totalRows.filter((x) => x.current === 1),
				k.key,
			);
			const previous = value(
				totalRows.filter((x) => x.current === 0),
				k.key,
			);
			const target = targetRows.find((t) => t.key === k.key);
			const targetValue = k.unit === "ratio" && target ? target.target / 1000 : null;
			return {
				key: k.key,
				label: k.label,
				unit: k.unit,
				formula: k.formula,
				higherIsBetter: k.higherIsBetter,
				value: current?.value ?? null,
				numerator: current?.num ?? 0,
				denominator: current?.den ?? 0,
				previous: previous?.value ?? null,
				target: targetValue,
				targetIsExample: target?.isExample === 1,
				meetsTarget: meetsTarget(current?.value ?? null, targetValue, k.higherIsBetter),
			};
		});
		const unitMap = new Map<
			string,
			{ unitId: string; unit: string; floor: string; metrics: Record<string, number | null> }
		>();
		for (const row of (byUnit?.results ?? []) as Array<
			Sum & { unitId: string; unit: string; floor: string }
		>) {
			const entry = unitMap.get(row.unitId) ?? {
				unitId: row.unitId,
				unit: row.unit,
				floor: row.floor,
				metrics: {},
			};
			entry.metrics[row.metric] = row.den > 0 ? row.num / row.den : null;
			unitMap.set(row.unitId, entry);
		}
		const issueRows = (issues?.results ?? []) as Array<{ label: string; n: number }>;
		const issueTotal = issueRows.reduce((s, x) => s + x.n, 0);
		let cumulative = 0;
		const cycleRow = cycle?.results[0] as { n: number | null; median: number | null } | undefined;
		return c.json({
			month,
			range: r,
			site: (site?.results[0] as { name: string } | undefined)?.name ?? null,
			sites: sites?.results ?? [],
			indicators,
			units: [...unitMap.values()],
			issuesPareto: issueRows.map((x) => {
				cumulative += x.n;
				return { ...x, share: x.n / issueTotal, cumulative: cumulative / issueTotal };
			}),
			hotspots: ((hotspots?.results ?? []) as Array<{ fails: number; n: number }>).map((h) => ({
				...h,
				failRate: h.fails / h.n,
			})),
			acceptedNonconformities: accepted?.results ?? [],
			cycleHours: { n: cycleRow?.n ?? 0, median: cycleRow?.median ?? null },
			notes: notes?.results ?? [],
			generatedAt: new Date().toISOString(),
		});
	})
	/** Acción de mejora del informe. Solo inserción: corregir es agregar otra nota. */
	.post("/monthly/notes", requireRole(...NOTE_ROLES), async (c) => {
		const body = await readJson(c, NoteBody);
		await scopeOf(c, body.siteId ?? undefined);
		const noteId = uuidv7();
		const user = c.get("user");
		await c.env.DB.prepare(
			"INSERT INTO report_notes (id, period, site_id, body, author_id, created_by) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(noteId, body.month, body.siteId ?? null, body.body, user.id, user.id)
			.run();
		await audit(c, {
			action: "report_note.created",
			entity: "report_note",
			entityId: noteId,
			diff: { month: body.month, siteId: body.siteId ?? null },
		});
		return c.json({ id: noteId }, 201);
	})
	/** Lecturas ATP del rango, en páginas de 2.000 para no pasar del CPU del plan gratuito. */
	.get("/atp-readings", async (c) => {
		const query = parse(RangeQuery, c.req.query());
		const scope = await scopeOf(c, query.siteId);
		const [afterAt, afterId] = query.after ? query.after.split("|") : [null, null];
		const { results } = await c.env.DB.prepare(
			`SELECT x.id, x.measured_at AS measuredAt, w.code AS orderCode, s.name AS site, u.name AS unit,
				a.code AS assetCode, a.name AS asset, t.name AS assetType, c.name AS checkpoint,
				c.surface_category AS surface, x.attempt, x.rlu, x.band, l.model AS luminometerModel,
				l.serial AS luminometerSerial, sl.lot AS swabLot, ts.pass_max AS passMax, ts.caution_max AS cautionMax,
				ts.version AS thresholdVersion
			FROM atp_readings x JOIN work_orders w ON w.id = x.work_order_id ${ORDER_JOIN}
			JOIN sites s ON s.id = f.site_id JOIN asset_types t ON t.id = a.asset_type_id
			JOIN checkpoints c ON c.id = x.checkpoint_id JOIN luminometers l ON l.id = x.luminometer_id
			JOIN swab_lots sl ON sl.id = x.swab_lot_id JOIN threshold_sets ts ON ts.id = x.threshold_set_id
			WHERE ${SITE_FILTER} AND (?3 IS NULL OR a.unit_id = ?3)
				AND x.measured_at >= ?4 AND x.measured_at < ?5
				AND (?6 IS NULL OR x.measured_at > ?6 OR (x.measured_at = ?6 AND x.id > ?7))
			ORDER BY x.measured_at, x.id LIMIT ${EXPORT_PAGE}`,
		)
			.bind(
				scope.allowed,
				scope.siteId,
				query.unitId ?? null,
				bogota(query.from),
				bogota(addDays(query.to, 1)),
				afterAt,
				afterId,
			)
			.all<{ id: string; measuredAt: string }>();
		const last = results.at(-1);
		return c.json({
			items: results,
			next: results.length === EXPORT_PAGE && last ? `${last.measuredAt}|${last.id}` : null,
		});
	})
	/** Actas listas del rango, para armar el ZIP en el navegador. */
	.get("/certificates", async (c) => {
		const query = parse(RangeQuery, c.req.query());
		const scope = await scopeOf(c, query.siteId);
		const { results } = await c.env.DB.prepare(
			`SELECT w.id AS orderId, w.code AS orderCode, u.name AS unit, ce.verification_code AS code,
				h.signed_at AS signedAt
			FROM handover_certificates ce JOIN handovers h ON h.id = ce.handover_id
			JOIN work_orders w ON w.id = ce.work_order_id ${ORDER_JOIN}
			WHERE ${SITE_FILTER} AND (?3 IS NULL OR a.unit_id = ?3) AND ce.status = 'ready'
				AND h.signed_at >= ?4 AND h.signed_at < ?5
			ORDER BY h.signed_at LIMIT 501`,
		)
			.bind(
				scope.allowed,
				scope.siteId,
				query.unitId ?? null,
				bogota(query.from),
				bogota(addDays(query.to, 1)),
			)
			.all();
		return c.json({ items: results.slice(0, 500), truncated: results.length > 500 });
	});
