import { Hono } from "hono";
import type { RoleKey } from "../../../db/schema/people.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { ApiError } from "../http/problem.ts";
import { sitesInScope } from "./catalog.ts";

/** Bandejas de seguimiento de Coordinación (ADR 0022). */
const ROLES: RoleKey[] = ["coordinator", "admin"];
const VIEWS = ["escalated", "not_executed", "pending_handover"] as const;
type View = (typeof VIEWS)[number];
const LIMIT = 200;

interface Row {
	id: string;
	code: string;
	status: string;
	scheduledDate: string;
	windowStart: string;
	attempt: number;
	reworkCount: number;
	extraAttempts: number;
	versionsSnapshotJson: string;
	updatedAt: string;
	assetCode: string;
	assetName: string;
	assetClass: string;
	unit: string;
	site: string;
}

export const followUpRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole(...ROLES))
	.get("/counts", async (c) => {
		const db = c.env.DB;
		const scope = await sitesInScope(db, c.get("user"), ROLES);
		const sites = scope ? [...scope] : [];
		const { results } = await db
			.prepare(
				`SELECT wo.status, COUNT(*) AS n FROM work_orders wo
				JOIN assets a ON a.id = wo.asset_id JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				WHERE wo.staged = 0 AND wo.status IN ('escalated', 'not_executed', 'pending_handover')
				${scope ? `AND f.site_id IN (${sites.map(() => "?").join(",") || "''"})` : ""}
				GROUP BY wo.status`,
			)
			.bind(...sites)
			.all<{ status: View; n: number }>();
		const counts: Record<View, number> = { escalated: 0, not_executed: 0, pending_handover: 0 };
		for (const r of results) counts[r.status] = r.n;
		return c.json(counts);
	})
	.get("/", async (c) => {
		const view = c.req.query("view") as View | undefined;
		if (!view || !VIEWS.includes(view)) {
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", "Vista no válida.");
		}
		const db = c.env.DB;
		const scope = await sitesInScope(db, c.get("user"), ROLES);
		const siteId = c.req.query("siteId");
		const sites = scope ? [...scope] : [];
		if (siteId && scope && !scope.has(siteId)) {
			throw new ApiError(403, "forbidden", "No tiene permiso", "La sede está fuera de su alcance.");
		}
		const filters: string[] = [];
		const binds: string[] = [view];
		if (siteId) {
			filters.push("f.site_id = ?");
			binds.push(siteId);
		} else if (scope) {
			filters.push(`f.site_id IN (${sites.map(() => "?").join(",") || "''"})`);
			binds.push(...sites);
		}
		const { results } = await db
			.prepare(
				`SELECT wo.id, wo.code, wo.status, wo.scheduled_date AS scheduledDate, wo.window_start AS windowStart,
				wo.attempt, wo.rework_count AS reworkCount, wo.extra_attempts AS extraAttempts,
				wo.versions_snapshot_json AS versionsSnapshotJson, wo.updated_at AS updatedAt,
				a.code AS assetCode, a.name AS assetName, a.class AS assetClass, u.name AS unit, s.name AS site
				FROM work_orders wo
				JOIN assets a ON a.id = wo.asset_id JOIN units u ON u.id = a.unit_id
				JOIN floors f ON f.id = u.floor_id JOIN sites s ON s.id = f.site_id
				WHERE wo.staged = 0 AND wo.status = ? ${filters.map((f) => `AND ${f}`).join(" ")}
				ORDER BY wo.updated_at ${view === "pending_handover" ? "DESC" : "ASC"} LIMIT ${LIMIT}`,
			)
			.bind(...binds)
			.all<Row>();
		const ids = results.map((r) => r.id);
		const marks = ids.map(() => "?").join(",");

		// Detalle de cada bandeja en una sola consulta adicional.
		const issues = new Map<
			string,
			{ reason: string; detail: string | null; suggestedDate: string; reportedBy: string }
		>();
		const failing = new Map<string, Array<{ name: string; rlu: number }>>();
		const accepted = new Set<string>();
		if (ids.length && view === "not_executed") {
			const { results: rows } = await db
				.prepare(
					`SELECT i.work_order_id AS orderId, i.reason_label AS reason, i.detail, i.suggested_date AS suggestedDate,
					us.full_name AS reportedBy, i.captured_at AS capturedAt
					FROM issues i JOIN users us ON us.id = i.reported_by
					WHERE i.work_order_id IN (${marks}) ORDER BY i.captured_at`,
				)
				.bind(...ids)
				.all<{
					orderId: string;
					reason: string;
					detail: string | null;
					suggestedDate: string;
					reportedBy: string;
				}>();
			for (const r of rows) issues.set(r.orderId, r);
		}
		if (ids.length && view === "escalated") {
			const { results: rows } = await db
				.prepare(
					`SELECT r.work_order_id AS orderId, cp.name, r.rlu FROM atp_readings r
					JOIN checkpoints cp ON cp.id = r.checkpoint_id
					WHERE r.work_order_id IN (${marks}) AND r.band = 'fail'
					AND r.attempt = (SELECT MAX(x.attempt) FROM atp_readings x WHERE x.work_order_id = r.work_order_id)
					ORDER BY cp.sort_order`,
				)
				.bind(...ids)
				.all<{ orderId: string; name: string; rlu: number }>();
			for (const r of rows) {
				const list = failing.get(r.orderId) ?? [];
				list.push({ name: r.name, rlu: r.rlu });
				failing.set(r.orderId, list);
			}
		}
		if (ids.length && view === "pending_handover") {
			const { results: rows } = await db
				.prepare(
					`SELECT DISTINCT work_order_id AS orderId FROM nonconformity_acceptances WHERE work_order_id IN (${marks})`,
				)
				.bind(...ids)
				.all<{ orderId: string }>();
			for (const r of rows) accepted.add(r.orderId);
		}

		return c.json({
			view,
			truncated: results.length === LIMIT,
			orders: results.map((r) => {
				const snapshot = JSON.parse(r.versionsSnapshotJson) as { maxReworkAttempts?: number };
				const issue = issues.get(r.id);
				return {
					id: r.id,
					code: r.code,
					status: r.status,
					scheduledDate: r.scheduledDate,
					windowStart: r.windowStart,
					attempt: r.attempt,
					reworkCount: r.reworkCount,
					extraAttempts: r.extraAttempts,
					maxReworkAttempts: snapshot.maxReworkAttempts ?? 2,
					updatedAt: r.updatedAt,
					asset: { code: r.assetCode, name: r.assetName, class: r.assetClass },
					unit: r.unit,
					site: r.site,
					...(view === "not_executed"
						? {
								issue: issue
									? {
											reason: issue.reason,
											detail: issue.detail,
											suggestedDate: issue.suggestedDate,
											reportedBy: issue.reportedBy,
										}
									: null,
							}
						: {}),
					...(view === "escalated" ? { failing: failing.get(r.id) ?? [] } : {}),
					...(view === "pending_handover" ? { acceptedNonconformity: accepted.has(r.id) } : {}),
				};
			}),
		});
	});
