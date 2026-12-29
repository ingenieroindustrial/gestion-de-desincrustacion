import { Hono } from "hono";
import type { WorkOrderKind } from "../../shared/schemas/scheduling.ts";
import type { WorkOrderStatus } from "../../shared/work-order/states.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { ensureScope, READ_REPORTS, requireAny } from "../http/access.ts";
import { ApiError } from "../http/problem.ts";

interface DetailRow {
	id: string;
	code: string;
	status: WorkOrderStatus;
	kind: WorkOrderKind;
	priority: 1 | 2 | 3;
	scheduledDate: string;
	/** Orden de un ciclo: `scheduledDate` es su cierre. */
	cycleId: string | null;
	doneAt: string | null;
	doneByName: string | null;
	closedAt: string | null;
	cancelReason: string | null;
	notes: string | null;
	assetId: string;
	assetCode: string;
	assetName: string;
	unitName: string;
	floorName: string;
	siteId: string;
	siteName: string;
	hasRound: number;
	readings: number;
	failing: number;
	signatures: number;
}

/** Detalle de solo lectura de una OD con su historia y las visitas anteriores del activo. */
export const orderDetailRoutes = new Hono<AppEnv>().use(requireAuth).get("/:id", async (c) => {
	const user = c.get("user");
	requireAny(user, READ_REPORTS);
	const db = c.env.DB;
	const order = await db
		.prepare(
			`SELECT w.id, w.code, w.status, w.kind, w.priority, w.scheduled_date AS scheduledDate, w.cycle_id AS cycleId, w.done_at AS doneAt,
			us.full_name AS doneByName, w.closed_at AS closedAt, w.cancel_reason AS cancelReason, w.notes,
			a.id AS assetId, a.code AS assetCode, a.name AS assetName, u.name AS unitName,
			f.name AS floorName, f.site_id AS siteId, s.name AS siteName, r.id IS NOT NULL AS hasRound,
			(SELECT COUNT(*) FROM round_readings x WHERE x.round_id = r.id) AS readings,
			(SELECT COUNT(*) FROM round_readings x WHERE x.round_id = r.id AND x.meets = 0 AND COALESCE(x.retest_meets, 0) = 0 AND COALESCE(x.third_meets, 0) = 0) AS failing,
			(SELECT COUNT(*) FROM round_signatures g WHERE g.round_id = r.id AND g.voided_at IS NULL) AS signatures
			FROM work_orders w JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id
			JOIN floors f ON f.id = u.floor_id JOIN sites s ON s.id = f.site_id
			LEFT JOIN rounds r ON r.work_order_id = w.id LEFT JOIN users us ON us.id = w.done_by
			WHERE w.id = ? AND w.staged = 0`,
		)
		.bind(c.req.param("id"))
		.first<DetailRow>();
	if (!order) throw new ApiError(404, "not_found", "Orden no encontrada");
	await ensureScope(db, user, READ_REPORTS, order.siteId);
	const [timeline, visits] = await Promise.all([
		db
			.prepare(
				`SELECT l.action, l.at, us.full_name AS actor FROM audit_log l LEFT JOIN users us ON us.id = l.actor_id
				WHERE l.entity = 'work_order' AND l.entity_id = ? ORDER BY l.at LIMIT 200`,
			)
			.bind(order.id)
			.all<{ action: string; at: string; actor: string | null }>(),
		db
			.prepare(
				`SELECT date, orderId, code FROM (
					SELECT date(w.done_at, '-5 hours') AS date, w.id AS orderId, w.code FROM work_orders w
					WHERE w.asset_id = ?1 AND w.id <> ?2 AND w.status IN ('done', 'closed')
					UNION ALL SELECT v.date, NULL, NULL FROM visit_history v WHERE v.asset_id = ?1
				) ORDER BY date DESC LIMIT 12`,
			)
			.bind(order.assetId, order.id)
			.all<{ date: string; orderId: string | null; code: string | null }>(),
	]);
	return c.json({
		...order,
		hasRound: order.hasRound === 1,
		timeline: timeline.results,
		visits: visits.results,
	});
});
