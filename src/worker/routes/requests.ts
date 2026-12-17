import { Hono } from "hono";
import type { RoleKey } from "../../../db/schema/people.ts";
import { uuidv7 } from "../../shared/ids.ts";
import {
	REQUEST_STATUSES,
	requestApproveSchema,
	requestCreateSchema,
	requestRejectSchema,
	type RequestKind,
	type RequestStatus,
} from "../../shared/schemas/requests.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv, CurrentUser } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { sitesInScope } from "./catalog.ts";
import { createWorkOrder } from "./work-orders.ts";

/** Quién pide (§2): el solicitante; la coordinación y la administración también pueden. */
const ASK: RoleKey[] = ["requester", "coordinator", "admin"];
/** Quién decide: la coordinación (y la administración). */
const DECIDE: RoleKey[] = ["coordinator", "admin"];
const PAGE = 50;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

type D1 = D1Database;

const hasRole = (user: CurrentUser, roles: RoleKey[]) =>
	user.roles.some((g) => roles.includes(g.role));

function forbidden(detail = "Su rol no permite realizar esta acción."): never {
	throw new ApiError(403, "forbidden", "No tiene permiso", detail);
}
function invalid(field: string, message: string): never {
	throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
		[field]: [message],
	});
}

/**
 * Activos sobre los que el usuario puede pedir: los de su servicio o sede según su
 * asignación de rol; `null` = todos. Devuelve el filtro SQL sobre `a` (activo) y `f` (piso).
 */
function askScope(user: CurrentUser): { sql: string; params: unknown[] } | null {
	const grants = user.roles.filter((g) => ASK.includes(g.role));
	if (grants.some((g) => g.siteId === null && g.unitId === null)) return null;
	const units = grants.flatMap((g) => (g.unitId ? [g.unitId] : []));
	const sites = grants.flatMap((g) => (g.siteId && !g.unitId ? [g.siteId] : []));
	return {
		sql: `(a.unit_id IN (SELECT value FROM json_each(?)) OR f.site_id IN (SELECT value FROM json_each(?)))`,
		params: [JSON.stringify(units), JSON.stringify(sites)],
	};
}

interface RequestRow {
	id: string;
	status: RequestStatus;
	kind: string;
	urgent: number;
	assetId: string;
	siteId: string;
	requestedBy: string;
	workOrderId: string | null;
}

async function loadRequest(db: D1, id: string): Promise<RequestRow> {
	const row = await db
		.prepare(
			`SELECT r.id, r.status, r.kind, r.urgent, r.asset_id AS assetId, f.site_id AS siteId,
			r.requested_by AS requestedBy, r.work_order_id AS workOrderId
			FROM requests r JOIN assets a ON a.id = r.asset_id JOIN units u ON u.id = a.unit_id
			JOIN floors f ON f.id = u.floor_id WHERE r.id = ?`,
		)
		.bind(id)
		.first<RequestRow>();
	if (!row) throw new ApiError(404, "not_found", "Solicitud no encontrada");
	return row;
}

async function ensureDecideScope(db: D1, user: CurrentUser, siteId: string) {
	if (!hasRole(user, DECIDE)) forbidden();
	const scope = await sitesInScope(db, user, DECIDE);
	if (scope !== null && !scope.has(siteId))
		forbidden("La solicitud es de una sede fuera de su alcance.");
}

function alreadyDecided(status: RequestStatus): never {
	throw new ApiError(
		409,
		"request_already_decided",
		"La solicitud ya se decidió",
		status === "approved" ? "Ya se aprobó y tiene su orden." : "Ya se rechazó.",
	);
}

const SELECT = `SELECT r.id, r.kind, r.urgent, r.reason, r.status, r.created_at AS createdAt,
	r.decided_at AS decidedAt, r.decision_note AS decisionNote, r.work_order_id AS workOrderId,
	wo.code AS workOrderCode, wo.scheduled_date AS scheduledDate, wo.status AS workOrderStatus,
	a.id AS assetId, a.code AS assetCode, a.name AS assetName, a.class AS assetClass,
	u.id AS unitId, u.name AS unitName, f.site_id AS siteId, s.name AS siteName,
	r.requested_by AS requestedBy, rq.full_name AS requestedByName, dc.full_name AS decidedByName
	FROM requests r JOIN assets a ON a.id = r.asset_id JOIN units u ON u.id = a.unit_id
	JOIN floors f ON f.id = u.floor_id JOIN sites s ON s.id = f.site_id
	JOIN users rq ON rq.id = r.requested_by LEFT JOIN users dc ON dc.id = r.decided_by
	LEFT JOIN work_orders wo ON wo.id = r.work_order_id`;

export const requestRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	/** Activos que el usuario puede pedir, para el buscador del formulario. */
	.get("/assets", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, ASK)) forbidden();
		const q = (c.req.query("q") ?? "").trim().replace(/[%_]/g, "").slice(0, 60);
		const where = ["a.active = 1", "(a.class = 'room' OR a.room_id IS NULL)"];
		const params: unknown[] = [];
		const scope = askScope(user);
		if (scope) {
			where.push(scope.sql);
			params.push(...scope.params);
		}
		if (q) {
			where.push("(a.code LIKE ? OR a.name LIKE ? OR u.name LIKE ?)");
			params.push(`%${q}%`, `%${q}%`, `%${q}%`);
		}
		const { results } = await c.env.DB.prepare(
			`SELECT a.id, a.code, a.name, a.class, a.status, u.name AS unitName, s.name AS siteName
			FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
			JOIN sites s ON s.id = f.site_id WHERE ${where.join(" AND ")}
			ORDER BY u.name, a.code LIMIT 20`,
		)
			.bind(...params)
			.all();
		return c.json({ items: results });
	})
	.post("/", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, ASK)) forbidden();
		const body = await readJson(c, requestCreateSchema);
		const db = c.env.DB;
		const scope = askScope(user);
		const asset = await db
			.prepare(
				`SELECT a.id, a.code, a.class, a.status, a.active, a.room_id AS roomId, r.code AS roomCode
				FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
				LEFT JOIN assets r ON r.id = a.room_id
				WHERE a.id = ?${scope ? ` AND ${scope.sql}` : ""}`,
			)
			.bind(body.assetId, ...(scope?.params ?? []))
			.first<{
				id: string;
				code: string;
				class: string;
				status: string;
				active: number;
				roomId: string | null;
				roomCode: string | null;
			}>();
		if (!asset) invalid("assetId", "Ese lugar o equipo no existe o no es de su servicio.");
		if (asset.active !== 1) invalid("assetId", "Ese lugar o equipo está archivado.");
		if (asset.class === "equipment" && asset.roomId)
			invalid(
				"assetId",
				`Este equipo está en la habitación ${asset.roomCode ?? ""}: pida la desincrustación de la habitación (ADR 0018).`,
			);
		const open = await db
			.prepare("SELECT id FROM requests WHERE asset_id = ? AND status = 'pending' LIMIT 1")
			.bind(asset.id)
			.first<{ id: string }>();
		if (open)
			throw new ApiError(
				409,
				"request_already_pending",
				"Ya hay una solicitud pendiente",
				`${asset.code} ya tiene una solicitud esperando a la coordinación.`,
			);
		const id = uuidv7();
		await db
			.prepare(
				"INSERT INTO requests (id, asset_id, requested_by, kind, urgent, reason) VALUES (?, ?, ?, ?, ?, ?)",
			)
			.bind(id, asset.id, user.id, body.kind, body.urgent ? 1 : 0, body.reason)
			.run();
		await audit(c, {
			action: "request.created",
			entity: "request",
			entityId: id,
			diff: { assetCode: asset.code, kind: body.kind, urgent: body.urgent },
		});
		return c.json({ id, status: "pending" }, 201);
	})
	/**
	 * Lista: el solicitante ve las suyas; la coordinación, las de sus sedes. Pendientes
	 * primero las urgentes y luego las más antiguas; las decididas, las más recientes.
	 */
	.get("/", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, ASK)) forbidden();
		const db = c.env.DB;
		const status = c.req.query("status") ?? "pending";
		if (!(REQUEST_STATUSES as readonly string[]).includes(status))
			invalid("status", "Estado no válido.");
		const where = ["r.status = ?"];
		const params: unknown[] = [status];
		const mine = c.req.query("mine") === "1" || !hasRole(user, DECIDE);
		if (mine) {
			where.push("r.requested_by = ?");
			params.push(user.id);
		} else {
			const scope = await sitesInScope(db, user, DECIDE);
			if (scope !== null) {
				where.push("f.site_id IN (SELECT value FROM json_each(?))");
				params.push(JSON.stringify([...scope]));
			}
		}
		const order =
			status === "pending" ? "r.urgent DESC, r.created_at ASC, r.id" : "r.decided_at DESC, r.id";
		const offset = Math.max(0, Math.min(Number(c.req.query("offset") ?? 0) || 0, 5000));
		const [list, counts] = await db.batch([
			db
				.prepare(
					`${SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ${PAGE + 1} OFFSET ${offset}`,
				)
				.bind(...params),
			db
				.prepare(
					`SELECT r.status, COUNT(*) AS n FROM requests r JOIN assets a ON a.id = r.asset_id
					JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
					WHERE ${where.slice(1).concat("1 = 1").join(" AND ")} GROUP BY r.status`,
				)
				.bind(...params.slice(1)),
		]);
		const rows = (list?.results ?? []) as Record<string, unknown>[];
		const totals = Object.fromEntries(REQUEST_STATUSES.map((s) => [s, 0])) as Record<
			RequestStatus,
			number
		>;
		for (const r of (counts?.results ?? []) as { status: RequestStatus; n: number }[])
			totals[r.status] = r.n;
		return c.json({
			items: rows.slice(0, PAGE).map((r) => ({ ...r, urgent: r.urgent === 1 })),
			nextOffset: rows.length > PAGE ? offset + PAGE : null,
			totals,
		});
	})
	/** Aprobar y programar en un paso: crea la OD con el tipo de la solicitud. */
	.post("/:id/approve", async (c) => {
		const user = c.get("user");
		const db = c.env.DB;
		const request = await loadRequest(db, c.req.param("id"));
		await ensureDecideScope(db, user, request.siteId);
		if (request.status !== "pending") alreadyDecided(request.status);
		const body = await readJson(c, requestApproveSchema);
		const reason = await db
			.prepare("SELECT reason FROM requests WHERE id = ?")
			.bind(request.id)
			.first<{ reason: string }>();
		const order = await createWorkOrder(c, {
			...body,
			assetId: request.assetId,
			kind: request.kind as RequestKind,
			notes: body.notes ?? `Solicitud: ${reason?.reason ?? ""}`.slice(0, 500),
		});
		// Solo pasa a aprobada si seguía pendiente: dos aprobaciones a la vez no crean dos enlaces.
		const result = await db
			.prepare(
				`UPDATE requests SET status = 'approved', work_order_id = ?, decided_by = ?, decided_at = ${NOW},
				updated_at = ${NOW} WHERE id = ? AND status = 'pending'`,
			)
			.bind(order.id, user.id, request.id)
			.run();
		if (result.meta.changes === 0) {
			await db
				.prepare(
					`UPDATE work_orders SET status = 'cancelled', cancel_reason = 'Solicitud aprobada dos veces', updated_at = ${NOW} WHERE id = ?`,
				)
				.bind(order.id)
				.run();
			alreadyDecided("approved");
		}
		await audit(c, {
			action: "request.approved",
			entity: "request",
			entityId: request.id,
			diff: { workOrderId: order.id, workOrderCode: order.code, scheduledDate: body.scheduledDate },
		});
		return c.json({ id: request.id, status: "approved", workOrder: order });
	})
	.post("/:id/reject", async (c) => {
		const user = c.get("user");
		const db = c.env.DB;
		const request = await loadRequest(db, c.req.param("id"));
		await ensureDecideScope(db, user, request.siteId);
		if (request.status !== "pending") alreadyDecided(request.status);
		const { note } = await readJson(c, requestRejectSchema);
		const result = await db
			.prepare(
				`UPDATE requests SET status = 'rejected', decision_note = ?, decided_by = ?, decided_at = ${NOW},
				updated_at = ${NOW} WHERE id = ? AND status = 'pending'`,
			)
			.bind(note, user.id, request.id)
			.run();
		if (result.meta.changes === 0) alreadyDecided("approved");
		await audit(c, {
			action: "request.rejected",
			entity: "request",
			entityId: request.id,
			diff: { note },
		});
		return c.json({ id: request.id, status: "rejected" });
	});
