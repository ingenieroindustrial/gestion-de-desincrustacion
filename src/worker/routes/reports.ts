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
import { READ_REPORTS } from "../http/access.ts";
import { sitesInScope } from "./catalog.ts";

const NOTE_ROLES = ["coordinator", "biomedical", "quality", "admin"] as const;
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
	const allowed = await sitesInScope(c.env.DB, c.get("user"), [...READ_REPORTS]);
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
	.use(requireAuth, requireRole(...READ_REPORTS))
	.get("/monthly", async (c) => {
		const { month, siteId } = parse(MonthQuery, c.req.query());
		const scope = await scopeOf(c, siteId);
		const r = monthRange(month);
		const db = c.env.DB;
		const q = (sql: string, ...extra: unknown[]) =>
			db.prepare(sql).bind(scope.allowed, scope.siteId, ...extra);
		const [totals, byUnit, hotspots, carried, notes, targets, site, sites] = await db.batch([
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
				`SELECT r.surface, SUM(r.meets = 0) AS fails, COUNT(*) AS n
					FROM round_readings r JOIN rounds o ON o.id = r.round_id JOIN work_orders w ON w.id = o.work_order_id ${ORDER_JOIN}
					WHERE ${SITE_FILTER} AND w.status <> 'cancelled' AND o.round_date BETWEEN ?3 AND ?4
					GROUP BY lower(r.surface) HAVING fails > 0 ORDER BY fails DESC, n LIMIT 10`,
				r.from,
				r.to,
			),
			// Lo que no se hizo en el mes: sigue vencido o pasó al mes siguiente.
			q(
				`SELECT w.id, w.code, a.code AS assetCode, a.name AS asset, u.name AS unit, w.scheduled_date AS scheduledDate, w.status
					FROM work_orders w ${ORDER_JOIN}
					WHERE ${SITE_FILTER} AND w.staged = 0 AND w.scheduled_date BETWEEN ?3 AND ?4 AND w.scheduled_date < date('now', '-5 hours')
					AND (w.status = 'scheduled' OR (w.status = 'cancelled' AND w.cancel_reason = 'carried_over'))
					ORDER BY w.scheduled_date, a.code LIMIT 300`,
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
		return c.json({
			month,
			range: r,
			site: (site?.results[0] as { name: string } | undefined)?.name ?? null,
			sites: sites?.results ?? [],
			indicators,
			units: [...unitMap.values()],
			hotspots: ((hotspots?.results ?? []) as Array<{ fails: number; n: number }>).map((h) => ({
				...h,
				failRate: h.fails / h.n,
			})),
			notDone: carried?.results ?? [],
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
	/** Mediciones de luminometría del rango, en páginas de 2.000 para no pasar del CPU del plan gratuito. */
	.get("/atp-readings", async (c) => {
		const query = parse(RangeQuery, c.req.query());
		const scope = await scopeOf(c, query.siteId);
		const [afterDate, afterId] = query.after ? query.after.split("|") : [null, null];
		const { results } = await c.env.DB.prepare(
			`SELECT x.id, o.round_date AS roundDate, w.code AS orderCode, s.name AS site, u.name AS unit,
				a.code AS assetCode, a.name AS asset, x.surface, x.rlu, x.meets, x.retest_rlu AS retestRlu,
				x.retest_meets AS retestMeets, x.notes
			FROM round_readings x JOIN rounds o ON o.id = x.round_id JOIN work_orders w ON w.id = o.work_order_id ${ORDER_JOIN}
			JOIN sites s ON s.id = f.site_id
			WHERE ${SITE_FILTER} AND w.status <> 'cancelled' AND (?3 IS NULL OR a.unit_id = ?3)
				AND o.round_date BETWEEN ?4 AND ?5
				AND (?6 IS NULL OR o.round_date > ?6 OR (o.round_date = ?6 AND x.id > ?7))
			ORDER BY o.round_date, x.id LIMIT ${EXPORT_PAGE}`,
		)
			.bind(
				scope.allowed,
				scope.siteId,
				query.unitId ?? null,
				query.from,
				query.to,
				afterDate,
				afterId,
			)
			.all<{ id: string; roundDate: string }>();
		const last = results.at(-1);
		return c.json({
			items: results,
			next: results.length === EXPORT_PAGE && last ? `${last.roundDate}|${last.id}` : null,
		});
	});
