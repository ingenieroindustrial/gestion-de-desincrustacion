import { Hono } from "hono";
import type { RoleKey } from "../../../db/schema/people.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { assertHandle, loadHead, loadSummary } from "../handover/summary.ts";
import { certificateOf, summaryJson } from "./handover.ts";

const DETAIL_ROLES: RoleKey[] = ["coordinator", "quality", "management", "admin"];

/** Detalle de solo lectura de una OD para la profundización del tablero (§4.7). */
export const orderDetailRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole(...DETAIL_ROLES))
	.get("/:id", async (c) => {
		const db = c.env.DB;
		const head = await loadHead(db, c.req.param("id"));
		assertHandle(c.get("user"), head, DETAIL_ROLES);
		const [summary, certificate, timeline, all] = await Promise.all([
			loadSummary(db, head),
			certificateOf(db, head.id),
			db
				.prepare(
					`SELECT l.action, l.at, us.full_name AS actor FROM audit_log l
					LEFT JOIN users us ON us.id = l.actor_id
					WHERE l.entity = 'work_order' AND l.entity_id = ? ORDER BY l.at LIMIT 200`,
				)
				.bind(head.id)
				.all<{ action: string; at: string; actor: string | null }>(),
			db
				.prepare(
					`SELECT w.window_start AS windowStart, w.window_end AS windowEnd, w.closed_at AS closedAt,
					w.cancel_reason AS cancelReason, w.notes, c.name AS crew, us.full_name AS assignee
					FROM work_orders w LEFT JOIN crews c ON c.id = w.crew_id LEFT JOIN users us ON us.id = w.assignee_id
					WHERE w.id = ?`,
				)
				.bind(head.id)
				.first(),
		]);
		const json = summaryJson(summary);
		return c.json({
			...json,
			// En el detalle se ven todos los intentos, no solo el último.
			readings: summary.readings,
			schedule: all,
			certificate: certificate
				? { code: certificate.code, status: certificate.status, signedAt: certificate.signedAt }
				: null,
			timeline: timeline.results,
		});
	});
