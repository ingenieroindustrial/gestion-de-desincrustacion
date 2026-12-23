import { type Context, Hono } from "hono";
import { WORK_END, WORK_START } from "../../shared/round/hours.ts";
import { uuidv7, workOrderCode } from "../../shared/ids.ts";
import {
	addDays,
	bogotaHhmm,
	bogotaInstant,
	type BulkRequest,
	bulkRequestSchema,
	cancelSchema,
	markDoneSchema,
	type WorkOrderCreate,
	type WorkOrderQuery,
	workOrderCreateSchema,
	workOrderQuerySchema,
	workOrderUpdateSchema,
} from "../../shared/schemas/work-orders.ts";
import { dayOverflow } from "../../shared/scheduling/day-limit.ts";
import { todayInBogota } from "../../shared/work-order/overdue.ts";
import { isPending, type WorkOrderStatus } from "../../shared/work-order/states.ts";
import { transition } from "../../shared/work-order/state-machine.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import { dayLoads } from "../day-load.ts";
import type { AppEnv, CurrentUser } from "../env.ts";
import { ensureScope, invalid, OPERATE, READ_ORDERS, requireAny } from "../http/access.ts";
import { idempotent } from "../http/idempotency.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { sitesInScope } from "./catalog.ts";

const PAGE = 100;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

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
	assetId: string;
	siteId: string;
	kind: string;
	minutes: number;
}

const ORDER_SELECT = `SELECT wo.id, wo.code, wo.status, wo.scheduled_date AS scheduledDate,
	wo.window_start AS windowStart, wo.window_end AS windowEnd, wo.priority, wo.notes,
	wo.asset_id AS assetId, f.site_id AS siteId, wo.kind,
	COALESCE(sr.own_minutes, t.standard_minutes) AS minutes
	FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN units u ON u.id = a.unit_id
	JOIN floors f ON f.id = u.floor_id JOIN asset_types t ON t.id = a.asset_type_id
	LEFT JOIN schedule_rules sr ON sr.asset_id = a.id`;

async function loadOrder(db: D1, id: string): Promise<OrderRow> {
	const row = await db
		.prepare(`${ORDER_SELECT} WHERE wo.id = ? AND wo.staged = 0`)
		.bind(id)
		.first<OrderRow>();
	if (!row) throw new ApiError(404, "not_found", "Orden no encontrada");
	return row;
}

/**
 * Marca una OD como realizada. Si el activo tenía órdenes pendientes más antiguas, quedan
 * canceladas como «pasó al mes siguiente»: la visita ya se hizo (ADR 0027).
 */
export function markDoneStatements(
	db: D1,
	order: { id: string; assetId: string; scheduledDate: string },
	doneAt: string,
	userId: string,
): D1PreparedStatement[] {
	return [
		db
			.prepare(
				`UPDATE work_orders SET status = 'done', done_at = ?, done_by = ?, updated_at = ${NOW}
				WHERE id = ? AND status = 'scheduled'`,
			)
			.bind(doneAt, userId, order.id),
		db
			.prepare(
				`UPDATE work_orders SET status = 'cancelled', cancel_reason = 'carried_over', updated_at = ${NOW}
				WHERE asset_id = ? AND id <> ? AND status = 'scheduled' AND staged = 0
				AND kind = 'scheduled' AND scheduled_date < ?`,
			)
			.bind(order.assetId, order.id, order.scheduledDate),
	];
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

const ROUND_FILTER: Record<NonNullable<WorkOrderQuery["round"]>, string> = {
	none: "rd.id IS NULL",
	draft: "rd.id IS NOT NULL AND wo.status <> 'closed'",
	signed: "rd.id IS NOT NULL AND wo.status = 'closed'",
};

// ── Listado ────────────────────────────────────────────────────────────────

const SORT_COLUMN: Record<WorkOrderQuery["sort"], string> = {
	date: "wo.window_start",
	code: "wo.code",
	asset: "a.code",
	status: "wo.status",
};

function parseQuery(params: URLSearchParams): WorkOrderQuery {
	const raw: Record<string, unknown> = {};
	for (const key of [
		"siteId",
		"floorId",
		"unitId",
		"assetClass",
		"kind",
		"round",
		"from",
		"to",
		"q",
		"sort",
		"dir",
	]) {
		const v = params.get(key);
		if (v) raw[key] = v;
	}
	const statuses = params.get("statuses");
	if (statuses) raw.statuses = statuses.split(",");
	if (params.get("overdue") === "1") raw.overdue = true;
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
	const scope = await sitesInScope(db, user, OPERATE);
	const found = new Map(rows.map((r) => [r.id, r]));
	const outcomes: BulkOutcome[] = [];
	const statements: D1PreparedStatement[] = [];
	const previous: Record<string, unknown>[] = [];

	// Se recorren desde el destino más lejano: así cada día libera antes lo que se le va.
	const moving = body.action === "move" ? body.days : 0;
	const dateOf = (id: string) => found.get(id)?.scheduledDate ?? "";
	if (moving !== 0) ids.sort((a, b) => Math.sign(moving) * dateOf(b).localeCompare(dateOf(a)));
	const loads = new Map<string, Map<string, number>>();
	if (moving !== 0 && rows.length > 0) {
		const dates = rows.flatMap((r) => [r.scheduledDate, addDays(r.scheduledDate, moving)]);
		for (const siteId of new Set(rows.map((r) => r.siteId)))
			loads.set(siteId, await dayLoads(db, siteId, dates));
	}

	for (const id of ids) {
		const o = found.get(id);
		if (!o) {
			outcomes.push({ id, code: "", ok: false, message: "La orden no existe." });
			continue;
		}
		const skip = (message: string) => outcomes.push({ id, code: o.code, ok: false, message });
		if (scope !== null && !scope.has(o.siteId)) {
			skip("Está en una sede fuera de tu alcance.");
			continue;
		}
		if (!isPending(o.status)) {
			skip("Ya se realizó o se canceló; no se puede cambiar.");
			continue;
		}
		const before = {
			id,
			status: o.status,
			scheduledDate: o.scheduledDate,
			windowStart: o.windowStart,
			windowEnd: o.windowEnd,
		};
		switch (body.action) {
			case "move": {
				const date = addDays(o.scheduledDate, body.days);
				const load = loads.get(o.siteId) ?? new Map<string, number>();
				const added = o.minutes;
				const overflow = dayOverflow(load.get(date) ?? 0, added);
				if (overflow) {
					skip(overflow);
					continue;
				}
				load.set(date, (load.get(date) ?? 0) + added);
				load.set(o.scheduledDate, (load.get(o.scheduledDate) ?? 0) - added);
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
			case "cancel": {
				const r = transition(o.status, { type: "cancel", reason: body.reason });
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

/** Rechaza la fecha si con esta visita el día pasa de 10 horas (ADR 0044). */
async function ensureDayFits(db: D1, siteId: string, minutes: number, date: string) {
	const loads = await dayLoads(db, siteId, [date]);
	const overflow = dayOverflow(loads.get(date) ?? 0, minutes);
	if (overflow) invalid("scheduledDate", overflow);
}

/** Crea una OD manual (§4.2) validando activo, alcance y duplicados. */
async function createWorkOrder(
	c: Context<AppEnv>,
	body: WorkOrderCreate,
): Promise<{ id: string; code: string; status: "scheduled" }> {
	const user = c.get("user");
	const db = c.env.DB;
	const asset = await db
		.prepare(
			`SELECT a.id, a.code, a.class, a.status, a.active, a.room_id AS roomId, r.code AS roomCode,
			f.site_id AS siteId, COALESCE(sr.own_minutes, t.standard_minutes) AS minutes,
			t.checkpoint_template_id AS templateId, t.protocol_id AS protocolId
			FROM assets a JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
			JOIN asset_types t ON t.id = a.asset_type_id LEFT JOIN schedule_rules sr ON sr.asset_id = a.id LEFT JOIN assets r ON r.id = a.room_id WHERE a.id = ?`,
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
			siteId: string;
			minutes: number;
			templateId: string | null;
			protocolId: string | null;
		}>();
	if (!asset) invalid("assetId", "El activo no existe.");
	await ensureScope(db, user, OPERATE, asset.siteId);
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
				AND status <> 'cancelled' LIMIT 1`,
			)
			.bind(asset.id, body.scheduledDate)
			.first<{ code: string }>();
		if (dup) invalid("scheduledDate", `El activo ya tiene la orden ${dup.code} ese día.`);
		// Lo urgente (alta, aislamiento, brote) no espera por el tope del día (ADR 0044).
		await ensureDayFits(db, asset.siteId, asset.minutes, body.scheduledDate);
	}

	const [template, protocol] = await Promise.all([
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
	]);
	const snapshot = {
		checkpointTemplateVersionId: template?.id ?? null,
		protocolVersionId: protocol?.id ?? null,
	};
	const windowStart = body.windowStart ?? WORK_START;
	const windowEnd = body.windowEnd ?? WORK_END;
	const id = uuidv7();
	const [code] = await nextCodes(db, Number(body.scheduledDate.slice(0, 4)), 1);
	await db
		.prepare(
			`INSERT INTO work_orders (id, code, asset_id, kind, priority, scheduled_date, window_start, window_end,
			status, versions_snapshot_json, notes, created_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`,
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
	return { id, code: code ?? "", status: "scheduled" };
}

export const workOrderRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		const user = c.get("user");
		requireAny(user, READ_ORDERS);
		const db = c.env.DB;
		const q = parseQuery(new URL(c.req.url).searchParams);
		const where = ["wo.staged = 0"];
		const params: unknown[] = [];
		const add = (sql: string, ...values: unknown[]) => {
			where.push(sql);
			params.push(...values);
		};
		const scope = await sitesInScope(db, user, READ_ORDERS);
		if (scope !== null) {
			if (scope.size === 0) return c.json({ items: [], nextCursor: null, total: 0 });
			add("f.site_id IN (SELECT value FROM json_each(?))", JSON.stringify([...scope]));
		}
		if (q.siteId) add("f.site_id = ?", q.siteId);
		if (q.unitId) add("a.unit_id = ?", q.unitId);
		if (q.floorId) add("u.floor_id = ?", q.floorId);
		if (q.assetClass) add("a.class = ?", q.assetClass);
		if (q.kind) add("wo.kind = ?", q.kind);
		if (q.from) add("wo.scheduled_date >= ?", q.from);
		if (q.to) add("wo.scheduled_date <= ?", q.to);
		if (q.statuses?.length)
			add("wo.status IN (SELECT value FROM json_each(?))", JSON.stringify(q.statuses));
		if (q.overdue) add("wo.status = 'scheduled' AND wo.scheduled_date < ?", todayInBogota());
		if (q.round) where.push(ROUND_FILTER[q.round]);
		if (q.q) {
			// «%» y «_» se buscan tal cual: hay códigos con guion bajo.
			const like = `%${q.q.replace(/[\\%_]/g, "\\$&")}%`;
			add(
				"(wo.code LIKE ? ESCAPE '\\' OR a.code LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\')",
				like,
				like,
				like,
			);
		}
		const from = `FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN units u ON u.id = a.unit_id
			JOIN floors f ON f.id = u.floor_id LEFT JOIN rounds rd ON rd.work_order_id = wo.id
			LEFT JOIN users us ON us.id = wo.done_by`;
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
				a.class AS assetClass, a.unit_id AS unitId, u.name AS unitName, f.name AS floorName, f.site_id AS siteId,
				wo.done_at AS doneAt, us.full_name AS doneByName, wo.closed_at AS closedAt,
				CASE WHEN rd.id IS NULL THEN 'none' WHEN wo.status = 'closed' THEN 'signed' ELSE 'draft' END AS round,
				(SELECT COUNT(*) FROM round_signatures sg WHERE sg.round_id = rd.id AND sg.voided_at IS NULL) AS signatures,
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
		requireAny(user, OPERATE);
		const body = await readJson(c, workOrderCreateSchema);
		return c.json(await createWorkOrder(c, body), 201);
	})
	.patch("/:id", async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, OPERATE, order.siteId);
		if (!isPending(order.status)) {
			throw new ApiError(
				409,
				"not_editable",
				"La orden ya no está pendiente",
				"Solo se editan órdenes pendientes.",
			);
		}
		const body = await readJson(c, workOrderUpdateSchema);
		const date = body.scheduledDate ?? order.scheduledDate;
		const start = body.windowStart ?? bogotaHhmm(order.windowStart);
		const end = body.windowEnd ?? bogotaHhmm(order.windowEnd);
		if (date !== order.scheduledDate && order.kind === "scheduled")
			await ensureDayFits(db, order.siteId, order.minutes, date);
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
	/** Realizada (ADR 0028). La fecha se elige cuando se registra después. */
	.post("/:id/done", idempotent, async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, OPERATE, order.siteId);
		const { doneOn } = await readJson(c, markDoneSchema);
		const r = transition(order.status, { type: "mark_done" });
		if (!r.ok) throw new ApiError(409, r.code, "No se puede marcar como realizada", r.message);
		const today = todayInBogota();
		if (doneOn && doneOn > today) invalid("doneOn", "La fecha no puede ser posterior a hoy.");
		const doneAt =
			doneOn && doneOn !== today ? bogotaInstant(doneOn, "12:00") : new Date().toISOString();
		await db.batch(markDoneStatements(db, order, doneAt, user.id));
		await audit(c, {
			action: "work_order.done",
			entity: "work_order",
			entityId: order.id,
			diff: { doneAt },
		});
		return c.json({ id: order.id, status: r.to, doneAt });
	})
	/** Devuelve a pendiente una orden marcada por error, si la ronda no tiene firmas. */
	.post("/:id/pending", idempotent, async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, OPERATE, order.siteId);
		const signed = await db
			.prepare(
				`SELECT COUNT(*) AS n FROM round_signatures s JOIN rounds r ON r.id = s.round_id
				WHERE r.work_order_id = ? AND s.voided_at IS NULL`,
			)
			.bind(order.id)
			.first<{ n: number }>();
		const r = transition(order.status, { type: "mark_pending", signatures: signed?.n ?? 0 });
		if (!r.ok) throw new ApiError(409, r.code, "No se puede devolver a pendiente", r.message);
		await db
			.prepare(
				`UPDATE work_orders SET status = 'scheduled', done_at = NULL, done_by = NULL, updated_at = ${NOW}
				WHERE id = ? AND status = 'done'`,
			)
			.bind(order.id)
			.run();
		await audit(c, { action: "work_order.pending", entity: "work_order", entityId: order.id });
		return c.json({ id: order.id, status: r.to });
	})
	.post("/:id/cancel", async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, OPERATE, order.siteId);
		const { reason } = await readJson(c, cancelSchema);
		const r = transition(order.status, { type: "cancel", reason });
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
	.post("/bulk", async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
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
	/** Cuentas de Seguimiento Biomédica: vencimientos, realizadas del mes y rondas por firmar o por llenar. */
	.get("/summary", async (c) => {
		const user = c.get("user");
		requireAny(user, READ_ORDERS);
		const db = c.env.DB;
		const q = parseQuery(new URL(c.req.url).searchParams);
		const scope = await sitesInScope(db, user, READ_ORDERS);
		const today = todayInBogota();
		const row = await db
			.prepare(
				`SELECT
				SUM(wo.status = 'scheduled' AND wo.scheduled_date < ?1) AS overdue,
				SUM(wo.status = 'scheduled' AND wo.scheduled_date = ?1) AS today,
				SUM(wo.status = 'scheduled' AND wo.scheduled_date > ?1 AND wo.scheduled_date <= ?2) AS week,
				SUM(wo.status = 'scheduled' AND wo.scheduled_date > ?2) AS later,
				SUM(wo.status IN ('done', 'closed') AND date(wo.done_at, '-5 hours') = ?1) AS doneToday,
				SUM(wo.status IN ('done', 'closed') AND substr(wo.scheduled_date, 1, 7) = substr(?1, 1, 7)) AS doneMonth,
				SUM(wo.status <> 'cancelled' AND substr(wo.scheduled_date, 1, 7) = substr(?1, 1, 7)) AS month,
				SUM(wo.status <> 'cancelled' AND ${ROUND_FILTER.draft}) AS unsigned,
				SUM(wo.status = 'done' AND ${ROUND_FILTER.none}) AS unfilled
				FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN units u ON u.id = a.unit_id
				JOIN floors f ON f.id = u.floor_id LEFT JOIN rounds rd ON rd.work_order_id = wo.id
				WHERE wo.staged = 0 AND (?3 IS NULL OR f.site_id IN (SELECT value FROM json_each(?3)))
				AND (?4 IS NULL OR f.site_id = ?4) AND (?5 IS NULL OR u.floor_id = ?5)
				AND (?6 IS NULL OR a.unit_id = ?6) AND (?7 IS NULL OR a.class = ?7)`,
			)
			.bind(
				today,
				addDays(today, 7),
				scope === null ? null : JSON.stringify([...scope]),
				q.siteId ?? null,
				q.floorId ?? null,
				q.unitId ?? null,
				q.assetClass ?? null,
			)
			.first<Record<string, number | null>>();
		return c.json({
			today,
			counts: Object.fromEntries(Object.entries(row ?? {}).map(([k, v]) => [k, v ?? 0])),
		});
	});
