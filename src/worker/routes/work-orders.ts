import { type Context, Hono } from "hono";
import type { RoleKey } from "../../../db/schema/people.ts";
import { uuidv7, workOrderCode } from "../../shared/ids.ts";
import {
	addDays,
	assignSchema,
	bogotaHhmm,
	bogotaInstant,
	type BulkRequest,
	bulkRequestSchema,
	cancelSchema,
	rescheduleSchema,
	savedFilterSchema,
	type WorkOrderCreate,
	type WorkOrderQuery,
	workOrderCreateSchema,
	workOrderQuerySchema,
	workOrderUpdateSchema,
} from "../../shared/schemas/work-orders.ts";
import { acceptNonconformitySchema } from "../../shared/field/schemas.ts";
import type { WorkOrderStatus } from "../../shared/work-order/states.ts";
import { transition, type WorkOrderEvent } from "../../shared/work-order/state-machine.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv, CurrentUser } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { sitesInScope } from "./catalog.ts";

/** Quién programa y quién solo consulta (§2). */
const WRITE: RoleKey[] = ["coordinator", "admin"];
const READ: RoleKey[] = ["coordinator", "quality", "admin"];
/** Estados en los que la OD todavía no empezó y se puede mover o editar. */
const EDITABLE = new Set<WorkOrderStatus>(["scheduled", "assigned"]);
const PAGE = 100;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
/** Máximo de reprocesos si la configuración no lo define (ADR 0011, configurable). */
const DEFAULT_MAX_REWORK = 2;

type D1 = D1Database;

interface OrderRow {
	id: string;
	code: string;
	status: WorkOrderStatus;
	scheduledDate: string;
	windowStart: string;
	windowEnd: string;
	priority: number;
	notes: string | null;
	crewId: string | null;
	assigneeId: string | null;
	reworkCount: number;
	siteId: string;
	unitId: string;
}

function forbidden(detail = "Su rol no permite realizar esta acción."): never {
	throw new ApiError(403, "forbidden", "No tiene permiso", detail);
}
function invalid(field: string, message: string): never {
	throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
		[field]: [message],
	});
}
const hasRole = (user: CurrentUser, roles: RoleKey[]) =>
	user.roles.some((g) => roles.includes(g.role));

async function ensureScope(db: D1, user: CurrentUser, roles: RoleKey[], siteId: string) {
	const scope = await sitesInScope(db, user, roles);
	if (scope !== null && !scope.has(siteId))
		forbidden("La orden pertenece a una sede fuera de su alcance.");
}

const ORDER_SELECT = `SELECT wo.id, wo.code, wo.status, wo.scheduled_date AS scheduledDate,
	wo.window_start AS windowStart, wo.window_end AS windowEnd, wo.priority, wo.notes,
	wo.crew_id AS crewId, wo.assignee_id AS assigneeId, wo.rework_count AS reworkCount,
	f.site_id AS siteId, a.unit_id AS unitId
	FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN units u ON u.id = a.unit_id
	JOIN floors f ON f.id = u.floor_id`;

async function loadOrder(db: D1, id: string): Promise<OrderRow> {
	const row = await db
		.prepare(`${ORDER_SELECT} WHERE wo.id = ? AND wo.staged = 0`)
		.bind(id)
		.first<OrderRow>();
	if (!row) throw new ApiError(404, "not_found", "Orden no encontrada");
	return row;
}

/** Cuadrilla activa de la misma sede y operario activo; `undefined` = no se cambia. */
async function checkAssignment(
	db: D1,
	siteId: string,
	crewId: string | null | undefined,
	assigneeId: string | null | undefined,
) {
	if (crewId) {
		const crew = await db
			.prepare("SELECT site_id AS siteId, active FROM crews WHERE id = ?")
			.bind(crewId)
			.first<{ siteId: string; active: number }>();
		if (!crew || crew.active !== 1) invalid("crewId", "La cuadrilla no existe o está archivada.");
		if (crew.siteId !== siteId) invalid("crewId", "La cuadrilla es de otra sede.");
	}
	if (assigneeId) {
		const op = await db
			.prepare(
				`SELECT 1 AS ok FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
				WHERE u.id = ? AND u.active = 1 AND r.key = 'operator' LIMIT 1`,
			)
			.bind(assigneeId)
			.first();
		if (!op) invalid("assigneeId", "Elija un operario activo.");
	}
}

function applyTransition(status: WorkOrderStatus, event: WorkOrderEvent, reworkCount: number) {
	return transition(status, event, {
		hasUnfitEquipment: false,
		reworkCount,
		maxReworkAttempts: DEFAULT_MAX_REWORK,
		extraAttemptsAuthorized: 0,
	});
}

/** Reserva `count` códigos consecutivos del año con un solo UPSERT atómico. */
export async function nextCodes(db: D1, year: number, count: number): Promise<string[]> {
	const row = await db
		.prepare(
			`INSERT INTO sequences (name, value) VALUES (?, ?)
			ON CONFLICT(name) DO UPDATE SET value = value + excluded.value RETURNING value`,
		)
		.bind(`work_order:${year}`, count)
		.first<{ value: number }>();
	const last = row?.value ?? count;
	return Array.from({ length: count }, (_, i) => workOrderCode(year, last - count + 1 + i));
}

// ── Listado ────────────────────────────────────────────────────────────────

const SORT_COLUMN: Record<WorkOrderQuery["sort"], string> = {
	date: "wo.window_start",
	code: "wo.code",
	asset: "a.code",
	status: "wo.status",
};

function parseQuery(params: URLSearchParams): WorkOrderQuery {
	const raw: Record<string, unknown> = {};
	for (const key of ["siteId", "unitId", "crewId", "kind", "from", "to", "q", "sort", "dir"]) {
		const v = params.get(key);
		if (v) raw[key] = v;
	}
	const statuses = params.get("statuses");
	if (statuses) raw.statuses = statuses.split(",");
	if (params.get("unassigned") === "1") raw.unassigned = true;
	const parsed = workOrderQuerySchema.safeParse(raw);
	if (!parsed.success) {
		throw new ApiError(400, "invalid_query", "Filtro inválido", parsed.error.issues[0]?.message);
	}
	return parsed.data;
}

const encodeCursor = (v: unknown, code: string) => btoa(JSON.stringify([v, code]));
function decodeCursor(cursor: string): [string, string] {
	try {
		const [v, code] = JSON.parse(atob(cursor)) as [unknown, unknown];
		if (typeof v === "string" && typeof code === "string") return [v, code];
	} catch {
		// cae al error de abajo
	}
	throw new ApiError(400, "invalid_cursor", "Cursor inválido");
}

// ── Acciones masivas ─────────────────────────────────────────────────────

interface BulkOutcome {
	id: string;
	code: string;
	ok: boolean;
	message?: string;
}

async function runBulk(db: D1, user: CurrentUser, body: BulkRequest) {
	const ids = [...new Set(body.ids)];
	const { results: rows } = await db
		.prepare(`${ORDER_SELECT} WHERE wo.id IN (SELECT value FROM json_each(?)) AND wo.staged = 0`)
		.bind(JSON.stringify(ids))
		.all<OrderRow>();
	const scope = await sitesInScope(db, user, WRITE);
	const found = new Map(rows.map((r) => [r.id, r]));
	const outcomes: BulkOutcome[] = [];
	const statements: D1PreparedStatement[] = [];
	const previous: Record<string, unknown>[] = [];

	if (body.action === "reassign") {
		const sites = new Set(rows.map((r) => r.siteId));
		for (const site of sites) await checkAssignment(db, site, body.crewId, body.assigneeId);
		if (!body.crewId && !body.assigneeId) invalid("crewId", "Elija una cuadrilla o un operario.");
	}

	for (const id of ids) {
		const o = found.get(id);
		if (!o) {
			outcomes.push({ id, code: "", ok: false, message: "La orden no existe." });
			continue;
		}
		const skip = (message: string) => outcomes.push({ id, code: o.code, ok: false, message });
		if (scope !== null && !scope.has(o.siteId)) {
			skip("Está en una sede fuera de su alcance.");
			continue;
		}
		if (!EDITABLE.has(o.status)) {
			skip("Ya empezó o terminó; no se puede cambiar.");
			continue;
		}
		const before = {
			id,
			status: o.status,
			scheduledDate: o.scheduledDate,
			windowStart: o.windowStart,
			windowEnd: o.windowEnd,
			crewId: o.crewId,
			assigneeId: o.assigneeId,
		};
		switch (body.action) {
			case "reassign": {
				const event =
					o.status === "scheduled" ? { type: "assign" as const } : { type: "reassign" as const };
				const r = applyTransition(o.status, event, o.reworkCount);
				if (!r.ok) {
					skip(r.message);
					continue;
				}
				statements.push(
					db
						.prepare(
							`UPDATE work_orders SET status = ?, crew_id = ?, assignee_id = ?, updated_at = ${NOW} WHERE id = ?`,
						)
						.bind(r.to, body.crewId, body.assigneeId, id),
				);
				break;
			}
			case "move": {
				const date = addDays(o.scheduledDate, body.days);
				const shift = body.days * 86_400_000;
				statements.push(
					db
						.prepare(
							`UPDATE work_orders SET scheduled_date = ?, window_start = ?, window_end = ?, updated_at = ${NOW} WHERE id = ?`,
						)
						.bind(
							date,
							new Date(new Date(o.windowStart).getTime() + shift).toISOString(),
							new Date(new Date(o.windowEnd).getTime() + shift).toISOString(),
							id,
						),
				);
				break;
			}
			case "window":
				statements.push(
					db
						.prepare(
							`UPDATE work_orders SET window_start = ?, window_end = ?, updated_at = ${NOW} WHERE id = ?`,
						)
						.bind(
							bogotaInstant(o.scheduledDate, body.windowStart),
							bogotaInstant(o.scheduledDate, body.windowEnd),
							id,
						),
				);
				break;
			case "cancel": {
				const r = applyTransition(o.status, { type: "cancel", reason: body.reason }, o.reworkCount);
				if (!r.ok) {
					skip(r.message);
					continue;
				}
				statements.push(
					db
						.prepare(
							`UPDATE work_orders SET status = 'cancelled', cancel_reason = ?, updated_at = ${NOW} WHERE id = ?`,
						)
						.bind(body.reason, id),
				);
				break;
			}
		}
		previous.push(before);
		outcomes.push({ id, code: o.code, ok: true });
	}

	const applied = outcomes.filter((o) => o.ok);
	let batchId: string | null = null;
	if (applied.length > 0) {
		// Un lote de acción masiva guarda los valores anteriores para deshacerlo (ADR 0020).
		batchId = uuidv7();
		const siteId = found.get(applied[0]?.id ?? "")?.siteId ?? "";
		const { ids: _ids, ...action } = body;
		statements.unshift(
			db
				.prepare(
					`INSERT INTO schedule_batches (id, source, site_id, status, expected_chunks, received_chunks,
					work_order_count, summary_json, activated_at, created_by)
					VALUES (?, 'bulk_edit', ?, 'active', 1, 1, ?, ?, ${NOW}, ?)`,
				)
				.bind(batchId, siteId, applied.length, JSON.stringify({ action, previous }), user.id),
		);
		await db.batch(statements);
	}
	return { batchId, applied: applied.length, skipped: outcomes.filter((o) => !o.ok), outcomes };
}

// ── Rutas ──────────────────────────────────────────────────────────────────

/** Órdenes de desincrustación (§4.2) bajo `/api/v1/work-orders`. Toda consulta filtra `staged = 0` (ADR 0019). */
/**
 * Crea una OD manual (§4.2) validando activo, alcance, duplicados y asignación. La usan
 * la programación manual y la aprobación de solicitudes ad hoc.
 */
export async function createWorkOrder(
	c: Context<AppEnv>,
	body: WorkOrderCreate,
): Promise<{ id: string; code: string; status: "assigned" | "scheduled" }> {
	const user = c.get("user");
	const db = c.env.DB;
	const asset = await db
		.prepare(
			`SELECT a.id, a.code, a.class, a.status, a.active, a.room_id AS roomId, r.code AS roomCode,
			u.window_start AS unitStart, u.window_end AS unitEnd, f.site_id AS siteId,
			t.checkpoint_template_id AS templateId, t.protocol_id AS protocolId
			FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
			JOIN asset_types t ON t.id = a.asset_type_id LEFT JOIN assets r ON r.id = a.room_id WHERE a.id = ?`,
		)
		.bind(body.assetId)
		.first<{
			id: string;
			code: string;
			class: string;
			status: string;
			active: number;
			roomId: string | null;
			roomCode: string | null;
			unitStart: string;
			unitEnd: string;
			siteId: string;
			templateId: string | null;
			protocolId: string | null;
		}>();
	if (!asset) invalid("assetId", "El activo no existe.");
	await ensureScope(db, user, WRITE, asset.siteId);
	if (asset.active !== 1) invalid("assetId", "El activo está archivado.");
	if (asset.status !== "active") invalid("assetId", "El activo está fuera de servicio o de baja.");
	if (asset.class === "equipment" && asset.roomId) {
		invalid(
			"assetId",
			`Este equipo está en la habitación ${asset.roomCode ?? ""}: se revisa en la orden de esa habitación (ADR 0018).`,
		);
	}
	if (body.kind === "scheduled") {
		const dup = await db
			.prepare(
				`SELECT code FROM work_orders WHERE asset_id = ? AND scheduled_date = ? AND staged = 0
				AND status NOT IN ('cancelled', 'not_executed') LIMIT 1`,
			)
			.bind(asset.id, body.scheduledDate)
			.first<{ code: string }>();
		if (dup) invalid("scheduledDate", `El activo ya tiene la orden ${dup.code} ese día.`);
	}
	await checkAssignment(db, asset.siteId, body.crewId, body.assigneeId);

	const [template, protocol, rework] = await Promise.all([
		asset.templateId
			? db
					.prepare(
						"SELECT id FROM checkpoint_template_versions WHERE template_id = ? ORDER BY version DESC LIMIT 1",
					)
					.bind(asset.templateId)
					.first<{ id: string }>()
			: null,
		asset.protocolId
			? db
					.prepare(
						"SELECT id FROM protocol_versions WHERE protocol_id = ? ORDER BY version DESC LIMIT 1",
					)
					.bind(asset.protocolId)
					.first<{ id: string }>()
			: null,
		db
			.prepare(
				"SELECT value_json AS v FROM settings WHERE key = 'rework.max_attempts' ORDER BY version DESC LIMIT 1",
			)
			.first<{ v: string }>(),
	]);
	const maxRework = rework ? Number((JSON.parse(rework.v) as { value?: unknown }).value) : NaN;
	const snapshot = {
		checkpointTemplateVersionId: template?.id ?? null,
		protocolVersionId: protocol?.id ?? null,
		maxReworkAttempts: Number.isInteger(maxRework) ? maxRework : DEFAULT_MAX_REWORK,
	};
	const windowStart = body.windowStart ?? asset.unitStart;
	const windowEnd = body.windowEnd ?? asset.unitEnd;
	const assigned = Boolean(body.crewId || body.assigneeId);
	const id = uuidv7();
	const [code] = await nextCodes(db, Number(body.scheduledDate.slice(0, 4)), 1);
	await db
		.prepare(
			`INSERT INTO work_orders (id, code, asset_id, kind, priority, scheduled_date, window_start, window_end,
			status, crew_id, assignee_id, versions_snapshot_json, notes, created_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			id,
			code,
			asset.id,
			body.kind,
			body.priority,
			body.scheduledDate,
			bogotaInstant(body.scheduledDate, windowStart),
			bogotaInstant(body.scheduledDate, windowEnd),
			assigned ? "assigned" : "scheduled",
			body.crewId ?? null,
			body.assigneeId ?? null,
			JSON.stringify(snapshot),
			body.notes ?? null,
			user.id,
		)
		.run();
	await audit(c, {
		action: "work_order.created",
		entity: "work_order",
		entityId: id,
		diff: { code, assetCode: asset.code, kind: body.kind, scheduledDate: body.scheduledDate },
	});
	if (assigned) {
		await audit(c, {
			action: "work_order.assigned",
			entity: "work_order",
			entityId: id,
			diff: { crewId: body.crewId ?? null, assigneeId: body.assigneeId ?? null },
		});
	}
	return { id, code: code ?? "", status: assigned ? "assigned" : "scheduled" };
}

export const workOrderRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, READ)) forbidden();
		const db = c.env.DB;
		const q = parseQuery(new URL(c.req.url).searchParams);
		const where = ["wo.staged = 0"];
		const params: unknown[] = [];
		const add = (sql: string, ...values: unknown[]) => {
			where.push(sql);
			params.push(...values);
		};
		const scope = await sitesInScope(db, user, READ);
		if (scope !== null) {
			if (scope.size === 0) return c.json({ items: [], nextCursor: null, total: 0 });
			add("f.site_id IN (SELECT value FROM json_each(?))", JSON.stringify([...scope]));
		}
		if (q.siteId) add("f.site_id = ?", q.siteId);
		if (q.unitId) add("a.unit_id = ?", q.unitId);
		if (q.crewId) add("wo.crew_id = ?", q.crewId);
		if (q.kind) add("wo.kind = ?", q.kind);
		if (q.from) add("wo.scheduled_date >= ?", q.from);
		if (q.to) add("wo.scheduled_date <= ?", q.to);
		if (q.statuses?.length)
			add("wo.status IN (SELECT value FROM json_each(?))", JSON.stringify(q.statuses));
		if (q.unassigned) where.push("wo.crew_id IS NULL AND wo.assignee_id IS NULL");
		if (q.q) {
			const like = `%${q.q.replace(/[%_]/g, "")}%`;
			add("(wo.code LIKE ? OR a.code LIKE ? OR a.name LIKE ?)", like, like, like);
		}
		const from = `FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN units u ON u.id = a.unit_id
			JOIN floors f ON f.id = u.floor_id LEFT JOIN crews cr ON cr.id = wo.crew_id
			LEFT JOIN users us ON us.id = wo.assignee_id`;
		const baseWhere = where.join(" AND ");
		const pageWhere = [...where];
		const pageParams = [...params];
		const col = SORT_COLUMN[q.sort];
		const cursor = c.req.query("cursor");
		if (cursor) {
			const [v, code] = decodeCursor(cursor);
			pageWhere.push(`(${col}, wo.code) ${q.dir === "asc" ? ">" : "<"} (?, ?)`);
			pageParams.push(v, code);
		}
		const { results } = await db
			.prepare(
				`SELECT wo.id, wo.code, wo.status, wo.kind, wo.priority, wo.scheduled_date AS scheduledDate,
				wo.window_start AS windowStart, wo.window_end AS windowEnd, wo.notes, wo.cancel_reason AS cancelReason,
				wo.batch_id AS batchId, wo.asset_id AS assetId, a.code AS assetCode, a.name AS assetName,
				a.class AS assetClass, a.unit_id AS unitId, u.name AS unitName, f.site_id AS siteId,
				wo.crew_id AS crewId, cr.name AS crewName, wo.assignee_id AS assigneeId, us.full_name AS assigneeName,
				${col} AS sortValue
				${from} WHERE ${pageWhere.join(" AND ")}
				ORDER BY ${col} ${q.dir}, wo.code ${q.dir} LIMIT ${PAGE + 1}`,
			)
			.bind(...pageParams)
			.all<Record<string, unknown> & { sortValue: string; code: string }>();
		const more = results.length > PAGE;
		const items = results.slice(0, PAGE);
		const last = items.at(-1);
		let total: number | null = null;
		if (!cursor) {
			const count = await db
				.prepare(`SELECT COUNT(*) AS n ${from} WHERE ${baseWhere}`)
				.bind(...params)
				.first<{ n: number }>();
			total = count?.n ?? 0;
		}
		return c.json({
			items: items.map(({ sortValue: _s, ...rest }) => rest),
			nextCursor: more && last ? encodeCursor(last.sortValue, last.code) : null,
			total,
		});
	})
	.post("/", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const body = await readJson(c, workOrderCreateSchema);
		return c.json(await createWorkOrder(c, body), 201);
	})
	.patch("/:id", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, order.siteId);
		if (!EDITABLE.has(order.status)) {
			throw new ApiError(
				409,
				"not_editable",
				"La orden ya empezó",
				"Solo se editan órdenes programadas o asignadas.",
			);
		}
		const body = await readJson(c, workOrderUpdateSchema);
		const date = body.scheduledDate ?? order.scheduledDate;
		const start = body.windowStart ?? bogotaHhmm(order.windowStart);
		const end = body.windowEnd ?? bogotaHhmm(order.windowEnd);
		const next = {
			scheduledDate: date,
			windowStart: bogotaInstant(date, start),
			windowEnd: bogotaInstant(date, end),
			priority: body.priority ?? order.priority,
			notes: body.notes === undefined ? order.notes : body.notes,
		};
		if (next.windowEnd <= next.windowStart)
			invalid("windowEnd", "La hora de fin debe ser posterior a la de inicio.");
		const diff: Record<string, { from: unknown; to: unknown }> = {};
		for (const key of Object.keys(next) as (keyof typeof next)[]) {
			if (next[key] !== order[key]) diff[key] = { from: order[key], to: next[key] };
		}
		if (Object.keys(diff).length === 0) return c.json({ id: order.id, changed: false });
		await db
			.prepare(
				`UPDATE work_orders SET scheduled_date = ?, window_start = ?, window_end = ?, priority = ?, notes = ?,
				updated_at = ${NOW} WHERE id = ?`,
			)
			.bind(
				next.scheduledDate,
				next.windowStart,
				next.windowEnd,
				next.priority,
				next.notes,
				order.id,
			)
			.run();
		await audit(c, {
			action: "work_order.updated",
			entity: "work_order",
			entityId: order.id,
			diff,
		});
		return c.json({ id: order.id, changed: true });
	})
	.post("/:id/assign", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, order.siteId);
		const body = await readJson(c, assignSchema);
		await checkAssignment(db, order.siteId, body.crewId, body.assigneeId);
		const event =
			order.status === "scheduled" ? { type: "assign" as const } : { type: "reassign" as const };
		const r = applyTransition(order.status, event, order.reworkCount);
		if (!r.ok) throw new ApiError(409, r.code, "No se puede asignar", r.message);
		await db
			.prepare(
				`UPDATE work_orders SET status = ?, crew_id = ?, assignee_id = ?, updated_at = ${NOW} WHERE id = ?`,
			)
			.bind(r.to, body.crewId ?? null, body.assigneeId ?? null, order.id)
			.run();
		await audit(c, {
			action: event.type === "assign" ? "work_order.assigned" : "work_order.reassigned",
			entity: "work_order",
			entityId: order.id,
			diff: {
				crewId: { from: order.crewId, to: body.crewId ?? null },
				assigneeId: { from: order.assigneeId, to: body.assigneeId ?? null },
			},
		});
		return c.json({ id: order.id, status: r.to });
	})
	.post("/:id/cancel", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, order.siteId);
		const { reason } = await readJson(c, cancelSchema);
		const r = applyTransition(order.status, { type: "cancel", reason }, order.reworkCount);
		if (!r.ok) throw new ApiError(409, r.code, "No se puede cancelar", r.message);
		await db
			.prepare(
				`UPDATE work_orders SET status = 'cancelled', cancel_reason = ?, updated_at = ${NOW} WHERE id = ?`,
			)
			.bind(reason, order.id)
			.run();
		await audit(c, {
			action: "work_order.cancelled",
			entity: "work_order",
			entityId: order.id,
			diff: { reason },
		});
		return c.json({ id: order.id, status: "cancelled" });
	})
	.post("/:id/reschedule", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, order.siteId);
		const body = await readJson(c, rescheduleSchema);
		const r = applyTransition(order.status, { type: "reschedule" }, order.reworkCount);
		if (!r.ok) throw new ApiError(409, r.code, "No se puede reprogramar", r.message);
		const start = body.windowStart ?? bogotaHhmm(order.windowStart);
		const end = body.windowEnd ?? bogotaHhmm(order.windowEnd);
		await db
			.prepare(
				`UPDATE work_orders SET status = 'scheduled', scheduled_date = ?, window_start = ?, window_end = ?,
				crew_id = NULL, assignee_id = NULL, attempt = attempt + 1, updated_at = ${NOW} WHERE id = ?`,
			)
			.bind(
				body.scheduledDate,
				bogotaInstant(body.scheduledDate, start),
				bogotaInstant(body.scheduledDate, end),
				order.id,
			)
			.run();
		await audit(c, {
			action: "work_order.rescheduled",
			entity: "work_order",
			entityId: order.id,
			diff: { scheduledDate: { from: order.scheduledDate, to: body.scheduledDate } },
		});
		return c.json({ id: order.id, status: "scheduled" });
	})
	// Escalamiento: lo resuelve Coordinación (ADR 0022).
	.post("/:id/escalation/authorize", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, order.siteId);
		const r = applyTransition(order.status, { type: "authorize_extra_attempt" }, order.reworkCount);
		if (!r.ok) throw new ApiError(409, r.code, "No se puede autorizar el intento", r.message);
		await db
			.prepare(
				`UPDATE work_orders SET status = ?, extra_attempts = extra_attempts + 1, updated_at = ${NOW}
				WHERE id = ? AND status = 'escalated'`,
			)
			.bind(r.to, order.id)
			.run();
		await audit(c, {
			action: "work_order.authorize_extra_attempt",
			entity: "work_order",
			entityId: order.id,
			diff: { from: order.status, to: r.to },
		});
		return c.json({ id: order.id, status: r.to });
	})
	.post("/:id/escalation/accept", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, WRITE, order.siteId);
		const { justification } = await readJson(c, acceptNonconformitySchema);
		// Si algún equipo quedó no apto, la OD sigue a NO_APTO en vez de a la entrega.
		const unfit = await db
			.prepare(
				`SELECT ec.unfit FROM equipment_checks ec WHERE ec.work_order_id = ?
				AND ec.captured_at = (SELECT MAX(x.captured_at) FROM equipment_checks x
					WHERE x.work_order_id = ec.work_order_id AND x.asset_id = ec.asset_id)
				AND ec.unfit = 1 LIMIT 1`,
			)
			.bind(order.id)
			.first();
		const r = transition(
			order.status,
			{ type: "accept_nonconformity", justification },
			{
				hasUnfitEquipment: unfit !== null,
				reworkCount: order.reworkCount,
				maxReworkAttempts: DEFAULT_MAX_REWORK,
				extraAttemptsAuthorized: 0,
			},
		);
		if (!r.ok) throw new ApiError(409, r.code, "No se puede aceptar la no conformidad", r.message);
		const now = new Date().toISOString();
		await db.batch([
			db
				.prepare(
					`UPDATE work_orders SET status = ?, updated_at = ${NOW} WHERE id = ? AND status = 'escalated'`,
				)
				.bind(r.to, order.id),
			db
				.prepare(
					`INSERT INTO nonconformity_acceptances (id, work_order_id, accepted_by, justification, accepted_at, created_by)
					VALUES (?, ?, ?, ?, ?, ?)`,
				)
				.bind(uuidv7(), order.id, user.id, justification, now, user.id),
		]);
		await audit(c, {
			action: "work_order.accept_nonconformity",
			entity: "work_order",
			entityId: order.id,
			diff: { from: order.status, to: r.to, justification },
		});
		return c.json({ id: order.id, status: r.to });
	})
	.post("/bulk", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, WRITE)) forbidden();
		const body = await readJson(c, bulkRequestSchema);
		const result = await runBulk(c.env.DB, user, body);
		if (result.batchId) {
			await audit(c, {
				action: `work_order.bulk_${body.action}`,
				entity: "schedule_batch",
				entityId: result.batchId,
				diff: {
					applied: result.applied,
					skipped: result.skipped.length,
					codes: result.outcomes.filter((o) => o.ok).map((o) => o.code),
				},
			});
		}
		return c.json(result);
	})
	/** Cuadrillas y operarios disponibles para asignar, según el alcance del usuario. */
	.get("/assignees", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, READ)) forbidden();
		const db = c.env.DB;
		const scope = await sitesInScope(db, user, READ);
		const sites = scope === null ? null : JSON.stringify([...scope]);
		const [crews, operators] = await Promise.all([
			db
				.prepare(
					`SELECT id, name, site_id AS siteId FROM crews WHERE active = 1
					${sites ? "AND site_id IN (SELECT value FROM json_each(?))" : ""} ORDER BY name`,
				)
				.bind(...(sites ? [sites] : []))
				.all(),
			db
				.prepare(
					`SELECT DISTINCT u.id, u.full_name AS fullName,
					(SELECT group_concat(cm.crew_id) FROM crew_members cm WHERE cm.user_id = u.id) AS crewIds
					FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
					WHERE u.active = 1 AND r.key = 'operator' ORDER BY u.full_name`,
				)
				.all<{ id: string; fullName: string; crewIds: string | null }>(),
		]);
		return c.json({
			crews: crews.results,
			operators: operators.results.map((o) => ({
				...o,
				crewIds: o.crewIds ? o.crewIds.split(",") : [],
			})),
		});
	});

/** Filtros guardados por usuario (§4.2). Cada quien ve y borra solo los suyos. */
export const savedFilterRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		const view = c.req.query("view") ?? "schedule";
		const { results } = await c.env.DB.prepare(
			"SELECT id, name, query_json AS queryJson FROM saved_filters WHERE user_id = ? AND view = ? ORDER BY name",
		)
			.bind(c.get("user").id, view)
			.all<{ id: string; name: string; queryJson: string }>();
		return c.json(
			results.map((r) => ({ id: r.id, name: r.name, query: JSON.parse(r.queryJson) as unknown })),
		);
	})
	.post("/", async (c) => {
		const user = c.get("user");
		if (!hasRole(user, READ)) forbidden();
		const body = await readJson(c, savedFilterSchema);
		const db = c.env.DB;
		const count = await db
			.prepare("SELECT COUNT(*) AS n FROM saved_filters WHERE user_id = ? AND view = ?")
			.bind(user.id, body.view)
			.first<{ n: number }>();
		if ((count?.n ?? 0) >= 30)
			invalid("name", "Tiene 30 filtros guardados; borre alguno antes de crear otro.");
		const id = uuidv7();
		await db
			.prepare(
				"INSERT INTO saved_filters (id, user_id, view, name, query_json) VALUES (?, ?, ?, ?, ?)",
			)
			.bind(id, user.id, body.view, body.name, JSON.stringify(body.query))
			.run();
		return c.json({ id, name: body.name, query: body.query }, 201);
	})
	.delete("/:id", async (c) => {
		const result = await c.env.DB.prepare("DELETE FROM saved_filters WHERE id = ? AND user_id = ?")
			.bind(c.req.param("id"), c.get("user").id)
			.run();
		if (result.meta.changes === 0) throw new ApiError(404, "not_found", "Filtro no encontrado");
		return c.body(null, 204);
	});
