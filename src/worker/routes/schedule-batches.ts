import { Hono } from "hono";
import { z } from "zod";
import { MAX_BATCH_WRITE_SHARE_KEY } from "../../shared/schemas/catalog.ts";
import { isoDateSchema } from "../../shared/schemas/common.ts";
import { DEFAULT_MAX_BATCH_WRITE_SHARE } from "../../shared/scheduling/budget.ts";
import { type HolidayOverride, holidaysForYear } from "../../shared/scheduling/holidays.ts";
import { cancelCycleSchema } from "../../shared/scheduling/cycle.ts";
import { isPending, type WorkOrderStatus } from "../../shared/work-order/states.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { CANCEL_CYCLE, ensureScope, OPERATE, READ_ORDERS, requireAny } from "../http/access.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { sitesInScope } from "./catalog.ts";

/**
 * Lotes de programación (ADR 0019, 0020 y 0046): cada ciclo y cada acción masiva queda como un lote
 * que se puede deshacer. Los planes, meses e importaciones anteriores se conservan.
 */

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

type D1 = D1Database;

function conflict(code: string, title: string, detail?: string): never {
	throw new ApiError(409, code, title, detail);
}

export async function maxBatchWriteShare(db: D1): Promise<number> {
	const row = await db
		.prepare("SELECT value_json AS v FROM settings WHERE key = ? ORDER BY version DESC LIMIT 1")
		.bind(MAX_BATCH_WRITE_SHARE_KEY)
		.first<{ v: string }>();
	const value = row ? Number((JSON.parse(row.v) as { value?: unknown }).value) : NaN;
	return Number.isFinite(value) && value > 0 && value <= 1 ? value : DEFAULT_MAX_BATCH_WRITE_SHARE;
}

/** Versiones vigentes de plantilla y protocolo por tipo de activo. */
export async function snapshots(db: D1): Promise<Map<string, string>> {
	const { results } = await db
		.prepare(
			`SELECT t.id,
			(SELECT v.id FROM checkpoint_template_versions v WHERE v.template_id = t.checkpoint_template_id
				ORDER BY v.version DESC LIMIT 1) AS templateVersionId,
			(SELECT p.id FROM protocol_versions p WHERE p.protocol_id = t.protocol_id
				ORDER BY p.version DESC LIMIT 1) AS protocolVersionId
			FROM asset_types t`,
		)
		.all<{ id: string; templateVersionId: string | null; protocolVersionId: string | null }>();
	return new Map(
		results.map((t) => [
			t.id,
			JSON.stringify({
				checkpointTemplateVersionId: t.templateVersionId,
				protocolVersionId: t.protocolVersionId,
			}),
		]),
	);
}

// ── Lotes ──────────────────────────────────────────────────────────────────

interface BatchRow {
	id: string;
	source: "plan" | "monthly" | "import" | "bulk_edit" | "cycle";
	planId: string | null;
	planName: string | null;
	siteId: string;
	siteName: string;
	status: "staging" | "active" | "undone" | "discarded";
	expectedChunks: number;
	receivedChunks: number;
	workOrderCount: number;
	summaryJson: string | null;
	activatedAt: string | null;
	undoneAt: string | null;
	undoneByName: string | null;
	createdAt: string;
	createdByName: string | null;
}
const BATCH_SELECT = `SELECT b.id, b.source, b.plan_id AS planId, p.name AS planName, b.site_id AS siteId,
	s.name AS siteName, b.status, b.expected_chunks AS expectedChunks, b.received_chunks AS receivedChunks,
	b.work_order_count AS workOrderCount, b.summary_json AS summaryJson, b.activated_at AS activatedAt,
	b.undone_at AS undoneAt, uu.full_name AS undoneByName, b.created_at AS createdAt,
	cu.full_name AS createdByName
	FROM schedule_batches b JOIN sites s ON s.id = b.site_id LEFT JOIN schedule_plans p ON p.id = b.plan_id
	LEFT JOIN users uu ON uu.id = b.undone_by LEFT JOIN users cu ON cu.id = b.created_by`;

interface BatchSummary {
	/** Mes AAAA-MM de una programación mensual. */
	month?: string;
	/** Fechas de un ciclo (ADR 0046). */
	cycle?: { startsOn: string; endsOn: string };
	/** Órdenes pendientes que este lote reemplazó. */
	carried?: string[];
	/** Ciclo anterior que se cerró antes, con su fecha de cierre original. */
	trimmed?: { id: string; endsOn: string };
	fileName?: string;
	expectedOrders?: number;
	chunks?: Record<string, { orders: number; conflicts: number; moved: number }>;
	action?: { action: string; [k: string]: unknown };
	previous?: {
		id: string;
		status: WorkOrderStatus;
		scheduledDate: string;
		windowStart: string;
		windowEnd: string;
	}[];
	undo?: {
		cancelled?: number;
		restored?: number;
		kept: { code: string; status: string }[];
		reason?: string;
	};
}

function batchOut(b: BatchRow) {
	const summary = (b.summaryJson ? JSON.parse(b.summaryJson) : {}) as BatchSummary;
	const { previous, carried, trimmed: _trimmed, ...rest } = summary;
	const undoable =
		b.status === "active" &&
		!b.undoneAt &&
		(b.source !== "bulk_edit" ||
			(summary.action?.action !== "cancel" && (previous?.length ?? 0) > 0));
	return {
		id: b.id,
		source: b.source,
		planId: b.planId,
		planName: b.planName,
		siteId: b.siteId,
		siteName: b.siteName,
		status: b.status,
		expectedChunks: b.expectedChunks,
		receivedChunks: b.receivedChunks,
		workOrderCount: b.workOrderCount,
		summary: { ...rest, carriedOver: carried?.length ?? 0 },
		activatedAt: b.activatedAt,
		undoneAt: b.undoneAt,
		undoneByName: b.undoneByName,
		createdAt: b.createdAt,
		createdByName: b.createdByName,
		undoable,
	};
}

async function loadBatch(db: D1, id: string): Promise<BatchRow> {
	const row = await db.prepare(`${BATCH_SELECT} WHERE b.id = ?`).bind(id).first<BatchRow>();
	if (!row) throw new ApiError(404, "not_found", "Lote no encontrado");
	return row;
}

export const scheduleBatchRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		const user = c.get("user");
		requireAny(user, READ_ORDERS);
		const db = c.env.DB;
		const scope = await sitesInScope(db, user, READ_ORDERS);
		const where: string[] = [];
		const params: unknown[] = [];
		if (scope !== null) {
			where.push("b.site_id IN (SELECT value FROM json_each(?))");
			params.push(JSON.stringify([...scope]));
		}
		const siteId = c.req.query("siteId");
		if (siteId) {
			where.push("b.site_id = ?");
			params.push(siteId);
		}
		const before = c.req.query("before");
		if (before) {
			where.push("b.created_at < ?");
			params.push(before);
		}
		const { results } = await db
			.prepare(
				`${BATCH_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
				ORDER BY b.created_at DESC LIMIT 51`,
			)
			.bind(...params)
			.all<BatchRow>();
		const page = results.slice(0, 50);
		return c.json({
			items: page.map(batchOut),
			nextBefore: results.length > 50 ? (page.at(-1)?.createdAt ?? null) : null,
		});
	})
	.get("/:id", async (c) => {
		const user = c.get("user");
		requireAny(user, READ_ORDERS);
		const b = await loadBatch(c.env.DB, c.req.param("id"));
		await ensureScope(c.env.DB, user, READ_ORDERS, b.siteId);
		return c.json(batchOut(b));
	})
	/** Descarta un lote en preparación: sus OD ocultas se cancelan, nunca se borran. */
	.post("/:id/discard", async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const db = c.env.DB;
		const batch = await loadBatch(db, c.req.param("id"));
		await ensureScope(db, user, OPERATE, batch.siteId);
		if (batch.status !== "staging")
			conflict("batch_not_staging", "El lote ya no está en preparación");
		await db.batch([
			db
				.prepare(
					`UPDATE work_orders SET status = 'cancelled', cancel_reason = 'batch_undone', updated_at = ${NOW}
					WHERE batch_id = ? AND staged = 1`,
				)
				.bind(batch.id),
			db
				.prepare(
					`UPDATE schedule_batches SET status = 'discarded', undone_at = ${NOW}, undone_by = ?, updated_at = ${NOW}
					WHERE id = ? AND status = 'staging'`,
				)
				.bind(user.id, batch.id),
		]);
		await audit(c, {
			action: "schedule_batch.discarded",
			entity: "schedule_batch",
			entityId: batch.id,
			diff: { workOrders: batch.workOrderCount },
		});
		return c.json(batchOut(await loadBatch(db, batch.id)));
	})
	/** Deshace un lote activo (ADR 0020). */
	.post("/:id/undo", async (c) => {
		const user = c.get("user");
		requireAny(user, OPERATE);
		const db = c.env.DB;
		const batch = await loadBatch(db, c.req.param("id"));
		await ensureScope(db, user, OPERATE, batch.siteId);
		// Un ciclo se anula con motivo y solo por quien lo dirige (ADR 0047).
		let reason: string | undefined;
		if (batch.source === "cycle") {
			requireAny(user, CANCEL_CYCLE);
			await ensureScope(db, user, CANCEL_CYCLE, batch.siteId);
			({ reason } = await readJson(c, cancelCycleSchema));
		}
		if (batch.status !== "active" || batch.undoneAt)
			conflict(
				"batch_not_undoable",
				"Este lote no se puede deshacer",
				"Ya se deshizo o no está activo.",
			);
		if (batch.source === "cycle") {
			const later = await db
				.prepare(
					`SELECT 1 FROM cycles c JOIN cycles n ON n.site_id = c.site_id AND n.cancelled_at IS NULL
					AND n.starts_on > c.starts_on WHERE c.batch_id = ?`,
				)
				.bind(batch.id)
				.first();
			if (later)
				conflict(
					"batch_not_undoable",
					"Este ciclo no se puede anular",
					"Ya hay un ciclo posterior. Anula primero el más reciente.",
				);
		}
		const summary = JSON.parse(batch.summaryJson ?? "{}") as BatchSummary;
		let undo: NonNullable<BatchSummary["undo"]>;

		if (batch.source === "bulk_edit") {
			if (summary.action?.action === "cancel" || !summary.previous?.length)
				conflict(
					"batch_not_undoable",
					"Este lote no se puede deshacer",
					"Una cancelación masiva no se deshace, porque CANCELADA es un estado final.",
				);
			const { results: current } = await db
				.prepare(
					`SELECT id, code, status FROM work_orders WHERE id IN (SELECT value FROM json_each(?)) AND staged = 0`,
				)
				.bind(JSON.stringify(summary.previous.map((p) => p.id)))
				.all<{ id: string; code: string; status: WorkOrderStatus }>();
			const byId = new Map(current.map((r) => [r.id, r]));
			const restore = summary.previous.filter((p) => {
				const now = byId.get(p.id);
				return now && isPending(now.status);
			});
			const keep = new Set(restore.map((p) => p.id));
			undo = {
				restored: restore.length,
				kept: current
					.filter((r) => !keep.has(r.id))
					.map((r) => ({ code: r.code, status: r.status })),
			};
			const statements = restore.map((p) =>
				db
					.prepare(
						`UPDATE work_orders SET scheduled_date = ?, window_start = ?, window_end = ?,
						updated_at = ${NOW} WHERE id = ? AND status = 'scheduled'`,
					)
					.bind(p.scheduledDate, p.windowStart, p.windowEnd, p.id),
			);
			statements.push(markUndone(db, batch.id, user.id, undo));
			await db.batch(statements);
		} else {
			const { results: kept } = await db
				.prepare(
					`SELECT code, status FROM work_orders WHERE batch_id = ? AND staged = 0
					AND status <> 'scheduled' AND COALESCE(cancel_reason, '') <> 'batch_undone'
					ORDER BY code LIMIT 500`,
				)
				.bind(batch.id)
				.all<{ code: string; status: string }>();
			const [cancelled] = await db.batch([
				db
					.prepare(
						`UPDATE work_orders SET status = 'cancelled', cancel_reason = 'batch_undone', updated_at = ${NOW}
						WHERE batch_id = ? AND staged = 0 AND status = 'scheduled' RETURNING id`,
					)
					.bind(batch.id),
				markUndone(db, batch.id, user.id, { kept, ...(reason ? { reason } : {}) }),
				// Lo que este lote había reemplazado vuelve a quedar pendiente, si no se realizó ya.
				db
					.prepare(
						`UPDATE work_orders SET status = 'scheduled', cancel_reason = NULL, updated_at = ${NOW}
						WHERE id IN (SELECT value FROM json_each(?1)) AND status = 'cancelled' AND cancel_reason IN ('carried_over', 'batch_undone')
						AND NOT EXISTS (SELECT 1 FROM work_orders n WHERE n.batch_id = ?2 AND n.asset_id = work_orders.asset_id
							AND n.status IN ('done', 'closed'))`,
					)
					.bind(JSON.stringify(summary.carried ?? []), batch.id),
				db
					.prepare(
						`UPDATE cycles SET cancelled_at = ${NOW}, updated_at = ${NOW} WHERE batch_id = ? AND cancelled_at IS NULL`,
					)
					.bind(batch.id),
				db
					.prepare(`UPDATE cycles SET ends_on = ?, updated_at = ${NOW} WHERE id = ?`)
					.bind(summary.trimmed?.endsOn ?? "", summary.trimmed?.id ?? ""),
			]);
			// RETURNING y no meta.changes: D1 suma las filas que escriben los triggers (ADR 0024).
			undo = {
				cancelled: cancelled?.results.length ?? 0,
				kept,
				...(reason ? { reason } : {}),
			};
			await db
				.prepare(
					"UPDATE schedule_batches SET summary_json = json_set(summary_json, '$.undo', json(?)) WHERE id = ?",
				)
				.bind(JSON.stringify(undo), batch.id)
				.run();
		}
		await audit(c, {
			action: batch.source === "cycle" ? "cycle.cancelled" : "schedule_batch.undone",
			entity: "schedule_batch",
			entityId: batch.id,
			diff: {
				source: batch.source,
				reason,
				cancelled: undo.cancelled,
				restored: undo.restored,
				kept: undo.kept.length,
			},
		});
		return c.json({ ...undo, batch: batchOut(await loadBatch(db, batch.id)) });
	});

function markUndone(db: D1, id: string, userId: string, undo: NonNullable<BatchSummary["undo"]>) {
	return db
		.prepare(
			`UPDATE schedule_batches SET status = 'undone', undone_at = ${NOW}, undone_by = ?, updated_at = ${NOW},
			summary_json = json_set(COALESCE(summary_json, '{}'), '$.undo', json(?)) WHERE id = ? AND status = 'active'`,
		)
		.bind(userId, JSON.stringify(undo), id);
}

// ── Festivos ───────────────────────────────────────────────────────────────

const holidayPutSchema = z.object({
	kind: z.enum(["added", "disabled"], { error: "Indica si agregas o desactivas el festivo." }),
	name: z.string().trim().max(80, "Usa máximo 80 caracteres.").default(""),
});

export const holidayRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	.get("/", async (c) => {
		const year = Number(c.req.query("year") ?? new Date().getUTCFullYear());
		if (!Number.isInteger(year) || year < 2000 || year > 2100)
			throw new ApiError(
				422,
				"validation_failed",
				"Hay datos por corregir",
				"El año no es válido.",
			);
		const { results } = await c.env.DB.prepare(
			"SELECT date, name, kind FROM holidays WHERE substr(date, 1, 4) = ?",
		)
			.bind(String(year))
			.all<HolidayOverride>();
		return c.json({ year, items: holidaysForYear(year, results) });
	})
	.put("/:date", async (c) => {
		const user = c.get("user");
		requireAny(user, ["admin"]);
		const date = isoDateSchema.safeParse(c.req.param("date"));
		if (!date.success)
			throw new ApiError(
				422,
				"validation_failed",
				"Hay datos por corregir",
				"La fecha no es válida.",
			);
		const body = await readJson(c, holidayPutSchema);
		if (body.kind === "added" && body.name.length < 3)
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				name: ["Escribe el nombre del festivo."],
			});
		await c.env.DB.prepare(
			`INSERT INTO holidays (date, name, kind, created_by) VALUES (?, ?, ?, ?)
			ON CONFLICT(date) DO UPDATE SET name = excluded.name, kind = excluded.kind, updated_at = ${NOW}`,
		)
			.bind(date.data, body.name, body.kind, user.id)
			.run();
		await audit(c, {
			action: body.kind === "added" ? "holiday.added" : "holiday.disabled",
			entity: "holiday",
			entityId: date.data,
			diff: { name: body.name },
		});
		const year = Number(date.data.slice(0, 4));
		const { results } = await c.env.DB.prepare(
			"SELECT date, name, kind FROM holidays WHERE substr(date, 1, 4) = ?",
		)
			.bind(String(year))
			.all<HolidayOverride>();
		return c.json({ year, items: holidaysForYear(year, results) });
	})
	/** Quita el ajuste: el día vuelve a lo que diga el cálculo. */
	.delete("/:date", async (c) => {
		const user = c.get("user");
		requireAny(user, ["admin"]);
		const date = c.req.param("date");
		const r = await c.env.DB.prepare("DELETE FROM holidays WHERE date = ?").bind(date).run();
		if (r.meta.changes === 0) throw new ApiError(404, "not_found", "Ese día no tiene ajustes");
		await audit(c, { action: "holiday.reset", entity: "holiday", entityId: date });
		return c.body(null, 204);
	});
