import { Hono } from "hono";
import { uuidv7 } from "../../shared/ids.ts";
import { bogotaInstant } from "../../shared/schemas/work-orders.ts";
import { writeBudget } from "../../shared/scheduling/budget.ts";
import { monthRange } from "../../shared/scheduling/days.ts";
import { type HolidayOverride, holidaysForYear } from "../../shared/scheduling/holidays.ts";
import { monthlyConfirmSchema, monthSchema } from "../../shared/scheduling/monthly.ts";
import { todayInBogota } from "../../shared/work-order/overdue.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { ensureScope, invalid, OPERATE, requireAny } from "../http/access.ts";
import { idempotent } from "../http/idempotency.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { maxBatchWriteShare, snapshots } from "./schedule-batches.ts";
import { nextCodes } from "./work-orders.ts";

/**
 * Programación mensual (ADR 0027). El servidor entrega los datos, el navegador arma la
 * propuesta (cabe en los 10 ms de CPU del plan gratuito, ADR 0014) y el servidor valida
 * y guarda lo confirmado en un solo lote.
 */

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

interface ContextAsset {
	id: string;
	code: string;
	name: string;
	class: "room" | "equipment";
	unitId: string;
	unitName: string;
	floorId: string;
	floorName: string;
	floorLevel: number;
	minutes: number;
	lastVisit: string | null;
	/** Fecha de la orden vencida más antigua que sigue pendiente. */
	overdueSince: string | null;
}

export const monthlyRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/context", async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const siteId = c.req.query("siteId") ?? "";
		if (!siteId) invalid("siteId", "Elija la sede.");
		const month = monthSchema.safeParse(c.req.query("month"));
		if (!month.success) invalid("month", "El mes debe tener el formato AAAA-MM.");
		const db = c.env.DB;
		await ensureScope(db, user, OPERATE, siteId);
		const range = monthRange(month.data);
		const today = todayInBogota();
		const [assets, orders, overrides, share] = await Promise.all([
			// Los equipos que están dentro de una habitación se revisan en la orden de la habitación (ADR 0018).
			db
				.prepare(
					`SELECT a.id, a.code, a.name, a.class, a.unit_id AS unitId, u.name AS unitName,
					f.id AS floorId, f.name AS floorName, f.level AS floorLevel, t.standard_minutes AS minutes,
					NULLIF(MAX(
						COALESCE((SELECT MAX(v.date) FROM visit_history v WHERE v.asset_id = a.id), ''),
						COALESCE((SELECT MAX(date(w.done_at, '-5 hours')) FROM work_orders w
							WHERE w.asset_id = a.id AND w.status IN ('done', 'closed')), '')
					), '') AS lastVisit,
					(SELECT MIN(w.scheduled_date) FROM work_orders w WHERE w.asset_id = a.id AND w.staged = 0
						AND w.status = 'scheduled' AND w.scheduled_date < ?2 AND w.scheduled_date < ?3) AS overdueSince
					FROM assets a JOIN asset_types t ON t.id = a.asset_type_id JOIN units u ON u.id = a.unit_id
					JOIN floors f ON f.id = u.floor_id
					WHERE f.site_id = ?1 AND a.active = 1 AND a.status = 'active'
					AND NOT (a.class = 'equipment' AND a.room_id IS NOT NULL)
					ORDER BY f.level, u.name, a.code`,
				)
				.bind(siteId, range.from, today)
				.all<ContextAsset>(),
			db
				.prepare(
					`SELECT w.id, w.code, w.status, w.scheduled_date AS date, w.asset_id AS assetId
					FROM work_orders w JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id
					JOIN floors f ON f.id = u.floor_id
					WHERE f.site_id = ? AND w.staged = 0 AND w.status <> 'cancelled'
					AND w.scheduled_date BETWEEN ? AND ? ORDER BY w.scheduled_date, w.code`,
				)
				.bind(siteId, range.from, range.to)
				.all(),
			db
				.prepare("SELECT date, name, kind FROM holidays WHERE substr(date, 1, 4) = ?")
				.bind(month.data.slice(0, 4))
				.all<HolidayOverride>(),
			maxBatchWriteShare(db),
		]);
		return c.json({
			month: month.data,
			today,
			assets: assets.results,
			orders: orders.results,
			holidays: holidaysForYear(Number(month.data.slice(0, 4)), overrides.results)
				.filter((h) => !h.disabled && h.date.startsWith(month.data))
				.map(({ date, name }) => ({ date, name })),
			maxBatchWriteShare: share,
		});
	})
	/** Guarda la propuesta confirmada: un lote con todas las órdenes del mes. */
	.post("/confirm", idempotent, async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const body = await readJson(c, monthlyConfirmSchema);
		const db = c.env.DB;
		await ensureScope(db, user, OPERATE, body.siteId);
		const today = todayInBogota();
		if (body.items.some((i) => i.date < today))
			invalid("items", "Hay fechas que ya pasaron. Actualice la propuesta.");
		const budget = writeBudget(body.items.length, await maxBatchWriteShare(db));
		if (budget.blocked)
			throw new ApiError(
				422,
				"batch_write_limit",
				"La programación es demasiado grande",
				`Escribiría unas ${budget.writes} filas y el máximo por lote es ${budget.limit}.`,
			);
		const range = monthRange(body.month);
		const ids = JSON.stringify(body.items.map((i) => i.assetId));
		const [valid, carried, snaps] = await Promise.all([
			db
				.prepare(
					`SELECT a.id, a.asset_type_id AS typeId, u.window_start AS windowStart, u.window_end AS windowEnd,
					EXISTS (SELECT 1 FROM work_orders w WHERE w.asset_id = a.id AND w.staged = 0 AND w.status <> 'cancelled'
						AND w.kind = 'scheduled' AND w.scheduled_date BETWEEN ?3 AND ?4) AS taken
					FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
					WHERE a.id IN (SELECT value FROM json_each(?1)) AND f.site_id = ?2 AND a.active = 1 AND a.status = 'active'
					AND NOT (a.class = 'equipment' AND a.room_id IS NOT NULL)`,
				)
				.bind(ids, body.siteId, range.from, range.to)
				.all<{
					id: string;
					typeId: string;
					windowStart: string;
					windowEnd: string;
					taken: number;
				}>(),
			// Lo vencido de meses anteriores pasa a este mes: la orden vieja cuenta como no realizada.
			db
				.prepare(
					`SELECT id FROM work_orders WHERE asset_id IN (SELECT value FROM json_each(?)) AND staged = 0
					AND status = 'scheduled' AND kind = 'scheduled' AND scheduled_date < ? AND scheduled_date < ?`,
				)
				.bind(ids, range.from, today)
				.all<{ id: string }>(),
			snapshots(db),
		]);
		const byId = new Map(valid.results.map((a) => [a.id, a]));
		if (body.items.some((i) => !byId.has(i.assetId) || byId.get(i.assetId)?.taken === 1))
			throw new ApiError(
				409,
				"monthly_stale",
				"La programación cambió",
				"El catálogo o las órdenes de este mes cambiaron mientras usted ajustaba la propuesta. Genérela de nuevo.",
			);
		const batchId = uuidv7();
		const codes = await nextCodes(db, Number(body.month.slice(0, 4)), body.items.length);
		const rows = [...body.items]
			.sort((a, b) => a.date.localeCompare(b.date))
			.map((item, i) => {
				const asset = byId.get(item.assetId) as (typeof valid.results)[number];
				return {
					id: uuidv7(),
					code: codes[i],
					assetId: item.assetId,
					date: item.date,
					ws: bogotaInstant(item.date, asset.windowStart),
					we: bogotaInstant(item.date, asset.windowEnd),
					snapshot: snaps.get(asset.typeId) ?? "{}",
				};
			});
		const carriedIds = carried.results.map((r) => r.id);
		await db.batch([
			db
				.prepare(
					`INSERT INTO schedule_batches (id, source, site_id, status, expected_chunks, received_chunks,
					work_order_count, summary_json, activated_at, created_by)
					VALUES (?, 'monthly', ?, 'active', 1, 1, ?, ?, ${NOW}, ?)`,
				)
				.bind(
					batchId,
					body.siteId,
					rows.length,
					JSON.stringify({ month: body.month, carried: carriedIds }),
					user.id,
				),
			db
				.prepare(
					`INSERT INTO work_orders (id, code, asset_id, kind, priority, scheduled_date, window_start, window_end,
					status, batch_id, versions_snapshot_json, staged, created_by)
					SELECT json_extract(value, '$.id'), json_extract(value, '$.code'), json_extract(value, '$.assetId'),
					'scheduled', 3, json_extract(value, '$.date'), json_extract(value, '$.ws'), json_extract(value, '$.we'),
					'scheduled', ?, json_extract(value, '$.snapshot'), 0, ? FROM json_each(?)`,
				)
				.bind(batchId, user.id, JSON.stringify(rows)),
			db
				.prepare(
					`UPDATE work_orders SET status = 'cancelled', cancel_reason = 'carried_over', updated_at = ${NOW}
					WHERE id IN (SELECT value FROM json_each(?)) AND status = 'scheduled'`,
				)
				.bind(JSON.stringify(carriedIds)),
		]);
		await audit(c, {
			action: "schedule_batch.monthly",
			entity: "schedule_batch",
			entityId: batchId,
			diff: { month: body.month, orders: rows.length, carriedOver: carriedIds.length },
		});
		return c.json({ batchId, orders: rows.length, carriedOver: carriedIds.length }, 201);
	});
