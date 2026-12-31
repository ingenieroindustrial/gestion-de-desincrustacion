import { type Context, Hono } from "hono";
import { z } from "zod";
import { uuidv7 } from "../../shared/ids.ts";
import { areaSuggestions } from "../../shared/round/area-equipment.ts";
import { isFutureCapture } from "../../shared/round/records.ts";
import {
	clearSignaturesSchema,
	type RoundContent,
	type RoundEquipment,
	roundGaps,
	roundHashInput,
	type RoundReading,
	roundSaveSchema,
	roundSignSchema,
	type SignatureRole,
	usesRegisteredSignature,
} from "../../shared/round/schemas.ts";
import { isoDateSchema } from "../../shared/schemas/common.ts";
import { bogotaInstant } from "../../shared/schemas/work-orders.ts";
import { canonicalJson, sha256Hex } from "../../shared/signature/canonical.ts";
import { addendumSchema } from "../../shared/signature/schemas.ts";
import { transition } from "../../shared/work-order/state-machine.ts";
import type { WorkOrderStatus } from "../../shared/work-order/states.ts";
import { audit } from "../audit.ts";
import { requireAuth } from "../auth/middleware.ts";
import type { AppEnv } from "../env.ts";
import { ensureScope, OPERATE, READ_REPORTS, requireAny } from "../http/access.ts";
import { idempotent } from "../http/idempotency.ts";
import { ApiError, readJson } from "../http/problem.ts";
import { sitesInScope } from "./catalog.ts";
import { roundStateSql } from "./round-state.ts";
import { currentPolicy } from "./signature-policies.ts";
import { markDoneStatements } from "./work-orders.ts";

/** Ronda de actividades de desincrustación (ADR 0029): formato, firmas e informe. */

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
/** Rondas por página del informe: las firmas pesan y el CPU por solicitud es de 10 ms (ADR 0014). */
const REPORT_PAGE = 25;

interface RoundOrder {
	id: string;
	code: string;
	status: WorkOrderStatus;
	scheduledDate: string;
	doneAt: string | null;
	closedAt: string | null;
	assetId: string;
	assetCode: string;
	assetName: string;
	assetClass: "room" | "equipment";
	unitId: string;
	unitName: string;
	floorName: string;
	siteId: string;
	siteName: string;
	/** Habitación donde el catálogo ubica el equipo. */
	roomId: string | null;
	roomCode: string | null;
	roomName: string | null;
}

const ORDER_SELECT = `SELECT w.id, w.code, w.status, w.scheduled_date AS scheduledDate, w.done_at AS doneAt,
	w.closed_at AS closedAt, a.id AS assetId, a.code AS assetCode, a.name AS assetName, a.class AS assetClass,
	a.unit_id AS unitId, u.name AS unitName, f.name AS floorName, f.site_id AS siteId, s.name AS siteName,
	rm.id AS roomId, rm.code AS roomCode, rm.name AS roomName`;
const ORDER_FROM = `FROM work_orders w JOIN assets a ON a.id = w.asset_id JOIN units u ON u.id = a.unit_id
	JOIN floors f ON f.id = u.floor_id JOIN sites s ON s.id = f.site_id
	LEFT JOIN assets rm ON rm.id = a.room_id`;

async function loadOrder(db: D1Database, id: string): Promise<RoundOrder> {
	const row = await db
		.prepare(`${ORDER_SELECT} ${ORDER_FROM} WHERE w.id = ? AND w.staged = 0`)
		.bind(id)
		.first<RoundOrder>();
	if (!row) throw new ApiError(404, "not_found", "Orden no encontrada");
	return row;
}

interface RoundRow {
	id: string;
	workOrderId: string;
	roundDate: string;
	startTime: string | null;
	endTime: string | null;
	specificLocation: string;
	otherNotes: string | null;
	batteryConnected: number | null;
	batteryReason: string | null;
	capturedAt: string;
	receivedAt: string;
	filledBy: string;
}

export interface RoundSignature {
	role: SignatureRole;
	fullName: string;
	jobTitle: string | null;
	signatureSvg: string;
	contentSha256: string;
	signedAt: string;
}

type StoredRound = RoundContent & {
	id: string;
	workOrderId: string;
	filledBy: string;
	capturedAt: string;
	receivedAt: string;
	signatures: RoundSignature[];
};

/** Rondas de varias órdenes en un solo lote de cuatro consultas. */
async function loadRounds(
	db: D1Database,
	orderIds: readonly string[],
): Promise<Map<string, StoredRound>> {
	const ids = JSON.stringify(orderIds);
	const inRounds =
		"JOIN rounds r ON r.id = x.round_id WHERE r.work_order_id IN (SELECT value FROM json_each(?))";
	const [rounds, equipment, readings, signatures] = await db.batch([
		db
			.prepare(
				`SELECT r.id, r.work_order_id AS workOrderId, r.round_date AS roundDate, r.start_time AS startTime,
				r.end_time AS endTime, r.specific_location AS specificLocation, r.other_notes AS otherNotes,
				r.battery_connected AS batteryConnected, r.battery_reason AS batteryReason,
				r.captured_at AS capturedAt, r.received_at AS receivedAt, us.full_name AS filledBy
				FROM rounds r JOIN users us ON us.id = r.filled_by
				WHERE r.work_order_id IN (SELECT value FROM json_each(?))`,
			)
			.bind(ids),
		db
			.prepare(
				`SELECT x.round_id AS roundId, x.name, x.serial, x.physical_state AS physicalState,
				x.functional_state AS functionalState, x.report_number AS reportNumber, x.notes
				FROM round_equipment x ${inRounds} ORDER BY x.round_id, x.sort_order`,
			)
			.bind(ids),
		db
			.prepare(
				`SELECT x.round_id AS roundId, x.surface, x.rlu, x.meets, x.retest_rlu AS retestRlu,
				x.retest_meets AS retestMeets, x.third_rlu AS thirdRlu, x.third_meets AS thirdMeets, x.notes
				FROM round_readings x ${inRounds} ORDER BY x.round_id, x.sort_order`,
			)
			.bind(ids),
		db
			.prepare(
				`SELECT x.round_id AS roundId, x.role, x.full_name AS fullName, x.job_title AS jobTitle,
				x.signature_svg AS signatureSvg, x.content_sha256 AS contentSha256, x.signed_at AS signedAt
				FROM round_signatures x ${inRounds} AND x.voided_at IS NULL ORDER BY x.signed_at`,
			)
			.bind(ids),
	]);
	const out = new Map<string, StoredRound>();
	const byId = new Map<string, StoredRound>();
	for (const row of (rounds?.results ?? []) as unknown as RoundRow[]) {
		const round: StoredRound = {
			...row,
			batteryConnected: row.batteryConnected === null ? null : row.batteryConnected === 1,
			equipment: [],
			readings: [],
			signatures: [],
		};
		out.set(row.workOrderId, round);
		byId.set(row.id, round);
	}
	type Child<T> = T & { roundId: string };
	for (const { roundId, ...e } of (equipment?.results ?? []) as unknown as Child<RoundEquipment>[])
		byId.get(roundId)?.equipment.push(e);
	for (const { roundId, meets, retestMeets, thirdMeets, ...r } of (readings?.results ??
		[]) as unknown as Child<
		Omit<RoundReading, "meets" | "retestMeets" | "thirdMeets"> & {
			meets: number;
			retestMeets: number | null;
			thirdMeets: number | null;
		}
	>[])
		byId.get(roundId)?.readings.push({
			...r,
			meets: meets === 1,
			retestMeets: retestMeets === null ? null : retestMeets === 1,
			thirdMeets: thirdMeets === null ? null : thirdMeets === 1,
		});
	for (const { roundId, ...s } of (signatures?.results ?? []) as unknown as Child<RoundSignature>[])
		byId.get(roundId)?.signatures.push(s);
	return out;
}

const contentHash = (code: string, round: RoundContent) =>
	sha256Hex(canonicalJson(roundHashInput(code, round)));

async function rluLimit(db: D1Database): Promise<number | null> {
	const row = await db
		.prepare(
			"SELECT json_extract(value_json, '$.value') AS v FROM settings WHERE key = 'round.rlu_limit' ORDER BY version DESC LIMIT 1",
		)
		.first<{ v: number | null }>();
	return typeof row?.v === "number" ? row.v : null;
}

/**
 * Con qué empieza una ronda nueva: los equipos que el catálogo ubica en la habitación, los asociados al área por su grupo (ADR 0048) y las superficies de la última
 * ronda. La primera vez, los puntos de la plantilla de su tipo. Los equipos agregados en otra
 * visita no se arrastran (ADR 0035), ni las superficies que eran de esos equipos.
 * Un área que es un equipo («TAC 2») no se agrega a sí misma, salvo que no tenga grupo: sin él, la
 * ronda empezaría vacía.
 */
async function suggestions(db: D1Database, order: RoundOrder) {
	const lastRound = `SELECT r.id FROM rounds r JOIN work_orders w ON w.id = r.work_order_id
		WHERE w.asset_id = ?1 AND w.id <> ?2 AND w.status <> 'cancelled' ORDER BY r.round_date DESC LIMIT 1`;
	const [surfaces, roomAssets, checkpoints, duration, group] = await db.batch([
		db
			.prepare(
				`SELECT surface, surface IN (SELECT name FROM round_equipment WHERE round_id = (${lastRound}))
				AS ofEquipment FROM round_readings WHERE round_id = (${lastRound}) ORDER BY sort_order`,
			)
			.bind(order.assetId, order.id),
		db
			.prepare(
				`SELECT name, COALESCE(serial, code) AS serial FROM assets
				WHERE active = 1 AND (room_id = ?1 OR (id = ?1 AND class = 'equipment' AND NOT EXISTS (
					SELECT 1 FROM equipment_groups g WHERE g.id = assets.equipment_group_id AND g.active = 1
				))) ORDER BY code`,
			)
			.bind(order.assetId),
		db
			.prepare(
				`SELECT c.name AS surface FROM checkpoints c WHERE c.template_version_id = (
					SELECT v.id FROM checkpoint_template_versions v JOIN asset_types t ON t.checkpoint_template_id = v.template_id
					JOIN assets a ON a.asset_type_id = t.id WHERE a.id = ? ORDER BY v.version DESC LIMIT 1)
				ORDER BY c.sort_order`,
			)
			.bind(order.assetId),
		db
			.prepare(
				"SELECT COALESCE(r.own_minutes, t.standard_minutes) AS minutes FROM assets a JOIN asset_types t ON t.id = a.asset_type_id LEFT JOIN schedule_rules r ON r.asset_id = a.id WHERE a.id = ?",
			)
			.bind(order.assetId),
		db
			.prepare(
				"SELECT g.equipment FROM assets a JOIN equipment_groups g ON g.id = a.equipment_group_id WHERE a.id = ? AND g.active = 1",
			)
			.bind(order.assetId),
	]);
	const pick = <T>(first: D1Result | undefined, second: D1Result | undefined) =>
		((first?.results.length ? first.results : second?.results) ?? []) as T[];
	const list = (group?.results[0] as { equipment: string } | undefined)?.equipment;
	const areaEquipment = list ? (JSON.parse(list) as string[]) : [];
	const measured = pick<{ surface: string; ofEquipment?: number }>(surfaces, checkpoints);
	return {
		...areaSuggestions(
			(roomAssets?.results ?? []) as { name: string; serial: string | null }[],
			areaEquipment,
			measured.filter((s) => areaEquipment.length === 0 || !s.ofEquipment).map((s) => s.surface),
		),
		/** Equipos del grupo del área: se puede agregar más de uno de cada uno (ADR 0048). */
		areaEquipment,
		/** Duración estándar del tipo de activo, para proponer la hora de inicio. */
		minutes: (duration?.results[0] as { minutes: number | null } | undefined)?.minutes ?? 45,
	};
}

/** Momento en que se hizo la visita según la ronda, sin pasar de la hora actual. */
function doneAtOf(round: Pick<RoundContent, "roundDate" | "endTime" | "startTime">): string {
	const at = bogotaInstant(round.roundDate, round.endTime ?? round.startTime ?? "12:00");
	const now = new Date().toISOString();
	return at < now ? at : now;
}

/** Firma elegida de la lista: el nombre y el trazo salen de lo registrado, no de lo que envía el cliente. */
async function registeredSigner(db: D1Database, role: SignatureRole, id: string) {
	if (!usesRegisteredSignature(role))
		throw new ApiError(
			422,
			"signer_not_allowed",
			"Quien recibe firma a mano",
			"Las firmas registradas son para quien entrega y quien revisa.",
		);
	const signer = await db
		.prepare(
			"SELECT full_name AS fullName, job_title AS jobTitle, signature_svg AS signatureSvg, can_review AS canReview FROM signers WHERE id = ? AND active = 1",
		)
		.bind(id)
		.first<{
			fullName: string;
			jobTitle: string | null;
			signatureSvg: string;
			canReview: number;
		}>();
	if (!signer)
		throw new ApiError(
			409,
			"signer_unavailable",
			"Esa firma ya no está en la lista",
			"Elige otro nombre o pide al Administrador que la active.",
		);
	if (role === "reviewed" && signer.canReview !== 1)
		throw new ApiError(
			422,
			"not_a_reviewer",
			"Esa persona no puede firmar en «Revisado por»",
			"Elige a una persona autorizada para revisar.",
		);
	return signer;
}

const reportQuery = z.object({
	ids: z.string().max(4000).optional(),
	from: isoDateSchema.optional(),
	to: isoDateSchema.optional(),
	siteId: z.string().max(64).optional(),
	unitId: z.string().max(64).optional(),
	/** La habitación con los equipos que están en ella. */
	roomId: z.string().max(64).optional(),
	/** Solo las hojas con alguna visita por firmar o por revisar, completas. */
	pending: z.enum(["sign", "review"]).optional(),
	after: z.string().max(80).optional(),
});

async function writable(c: Context<AppEnv>) {
	const user = c.get("user");
	requireAny(user, OPERATE);
	const db = c.env.DB;
	const order = await loadOrder(db, c.req.param("id") ?? "");
	await ensureScope(db, user, OPERATE, order.siteId);
	return { db, user, order };
}

export const roundRoutes = new Hono<AppEnv>()
	.use(requireAuth)
	/**
	 * Informe de rondas, por órdenes o por rango. Solo entran las visitas realizadas, en la fecha en que
	 * se realizó, aunque su ronda no esté llena (`round: null`), para registrarla desde ahí.
	 */
	.get("/report", async (c) => {
		const user = c.get("user");
		requireAny(user, READ_REPORTS);
		const parsed = reportQuery.safeParse(c.req.query());
		if (!parsed.success)
			throw new ApiError(422, "invalid_query", "Filtros no válidos", "Revisa los filtros.");
		const q = parsed.data;
		if (!q.ids && !(q.from && q.to))
			throw new ApiError(
				422,
				"invalid_query",
				"Filtros no válidos",
				"Elige las órdenes o un rango de fechas.",
			);
		const db = c.env.DB;
		const scope = await sitesInScope(db, user, READ_REPORTS);
		const { results } = await db
			.prepare(
				`WITH v AS (${ORDER_SELECT}, COALESCE(date(w.done_at, '-5 hours'), rd.round_date) AS visitDate,
				${roundStateSql("w")} AS roundState
				${ORDER_FROM} LEFT JOIN rounds rd ON rd.work_order_id = w.id
				WHERE w.staged = 0 AND w.status IN ('done', 'closed')
				AND (?1 IS NULL OR f.site_id IN (SELECT value FROM json_each(?1)))
				AND (?2 IS NULL OR w.id IN (SELECT value FROM json_each(?2)))
				AND (?5 IS NULL OR f.site_id = ?5) AND (?6 IS NULL OR a.unit_id = ?6)
				AND (?8 IS NULL OR a.id = ?8 OR a.room_id = ?8)
				) SELECT * FROM v WHERE (?3 IS NULL OR visitDate >= ?3) AND (?4 IS NULL OR visitDate <= ?4)
				AND (?7 IS NULL OR visitDate || '|' || code > ?7)
				AND (?9 IS NULL OR visitDate || '|' || COALESCE(roomId, assetId) IN (
					SELECT visitDate || '|' || COALESCE(roomId, assetId) FROM v
					WHERE roundState IN (SELECT value FROM json_each(?9))))
				ORDER BY visitDate, code LIMIT ${REPORT_PAGE + 1}`,
			)
			.bind(
				scope === null ? null : JSON.stringify([...scope]),
				q.ids ? JSON.stringify(q.ids.split(",").slice(0, 100)) : null,
				q.from ?? null,
				q.to ?? null,
				q.siteId ?? null,
				q.unitId ?? null,
				q.after ?? null,
				q.roomId ?? null,
				q.pending ? JSON.stringify(q.pending === "review" ? ["review"] : ["none", "draft"]) : null,
			)
			.all<RoundOrder & { visitDate: string }>();
		const page = results.slice(0, REPORT_PAGE);
		const last = page.at(-1);
		const rounds = await loadRounds(
			db,
			page.map((o) => o.id),
		);
		return c.json({
			items: page.map(({ visitDate, ...order }) => ({
				order,
				visitDate,
				round: rounds.get(order.id) ?? null,
			})),
			next: results.length > REPORT_PAGE && last ? `${last.visitDate}|${last.code}` : null,
		});
	})
	.get("/:id", async (c) => {
		const user = c.get("user");
		requireAny(user, READ_REPORTS);
		const db = c.env.DB;
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, READ_REPORTS, order.siteId);
		const [rounds, suggested, limit, policy, addenda] = await Promise.all([
			loadRounds(db, [order.id]),
			suggestions(db, order),
			rluLimit(db),
			currentPolicy(db),
			db
				.prepare(
					`SELECT d.id, d.reason, d.body, d.signed_at AS signedAt, us.full_name AS author FROM addenda d
					JOIN users us ON us.id = d.signed_by WHERE d.work_order_id = ? ORDER BY d.signed_at`,
				)
				.bind(order.id)
				.all(),
		]);
		const round = rounds.get(order.id) ?? null;
		return c.json({
			order,
			round,
			suggestions: suggested,
			rluLimit: limit,
			policy: policy ? { title: policy.title, acceptanceText: policy.acceptanceText } : null,
			addenda: addenda.results,
		});
	})
	/** Equipos de la sede realizados en un día: los únicos que se pueden agregar a la ronda (ADR 0035). */
	.get("/:id/equipment", async (c) => {
		const user = c.get("user");
		requireAny(user, READ_REPORTS);
		const db = c.env.DB;
		const date = isoDateSchema.safeParse(c.req.query("date"));
		if (!date.success)
			throw new ApiError(422, "invalid_query", "Fecha no válida", "Elige la fecha de la ronda.");
		const order = await loadOrder(db, c.req.param("id"));
		await ensureScope(db, user, READ_REPORTS, order.siteId);
		const { results } = await db
			.prepare(
				`SELECT DISTINCT a.code, a.name, COALESCE(a.serial, a.code) AS serial, u.name AS unitName
				${ORDER_FROM} WHERE w.staged = 0 AND w.status IN ('done', 'closed') AND a.class = 'equipment'
				AND date(w.done_at, '-5 hours') = ?1 AND f.site_id = ?2 AND a.id <> ?3
				ORDER BY a.unit_id <> ?4, u.name, a.code`,
			)
			.bind(date.data, order.siteId, order.assetId, order.unitId)
			.all();
		return c.json({ items: results });
	})
	/** Guarda la ronda completa. Se puede repetir hasta la primera firma. */
	.post("/:id", idempotent, async (c) => {
		const { db, user, order } = await writable(c);
		const body = await readJson(c, roundSaveSchema);
		if (order.status === "closed" || order.status === "cancelled")
			throw new ApiError(
				409,
				"terminal_state",
				"La ronda ya no se puede cambiar",
				order.status === "closed"
					? "Ya está cerrada con firmas. Registra la corrección como adenda."
					: "La orden está cancelada.",
			);
		const receivedAt = new Date().toISOString();
		if (isFutureCapture(body.capturedAt, receivedAt))
			throw new ApiError(
				422,
				"future_capture",
				"La hora del teléfono está adelantada",
				"Corrige la hora del dispositivo y guarda de nuevo.",
			);
		const current = await db
			.prepare(
				`SELECT r.id, r.captured_at AS capturedAt, (SELECT COUNT(*) FROM round_signatures s
				WHERE s.round_id = r.id AND s.voided_at IS NULL) AS signatures FROM rounds r WHERE r.work_order_id = ?`,
			)
			.bind(order.id)
			.first<{ id: string; capturedAt: string; signatures: number }>();
		if (current && current.signatures > 0)
			throw new ApiError(
				409,
				"round_signed",
				"La ronda ya tiene firmas",
				"Para corregirla, quita las firmas y vuelve a firmar.",
			);
		if (current && current.capturedAt > body.capturedAt)
			throw new ApiError(
				409,
				"round_newer",
				"Hay una versión más reciente de esta ronda",
				"Otra persona u otro dispositivo la guardó después. Ábrela de nuevo para ver los datos vigentes.",
			);
		const roundId = current?.id ?? uuidv7();
		const withIds = <T extends object>(rows: readonly T[]) =>
			JSON.stringify(rows.map((r, i) => ({ ...r, id: uuidv7(), sort: i })));
		const statements = [
			db
				.prepare(
					`INSERT INTO rounds (id, work_order_id, round_date, start_time, end_time, specific_location, other_notes,
					battery_connected, battery_reason, filled_by, captured_at, received_at, created_by)
					VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?10)
					ON CONFLICT(work_order_id) DO UPDATE SET round_date = excluded.round_date, start_time = excluded.start_time,
					end_time = excluded.end_time, specific_location = excluded.specific_location, other_notes = excluded.other_notes,
					battery_connected = excluded.battery_connected, battery_reason = excluded.battery_reason,
					filled_by = excluded.filled_by, captured_at = excluded.captured_at, received_at = excluded.received_at,
					updated_at = ${NOW}`,
				)
				.bind(
					roundId,
					order.id,
					body.roundDate,
					body.startTime,
					body.endTime,
					body.specificLocation,
					body.otherNotes,
					body.batteryConnected === null ? null : body.batteryConnected ? 1 : 0,
					body.batteryConnected === false ? body.batteryReason : null,
					user.id,
					body.capturedAt,
					receivedAt,
				),
			db.prepare("DELETE FROM round_equipment WHERE round_id = ?").bind(roundId),
			db.prepare("DELETE FROM round_readings WHERE round_id = ?").bind(roundId),
			db
				.prepare(
					`INSERT INTO round_equipment (id, round_id, sort_order, name, serial, physical_state, functional_state, report_number, notes)
					SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.sort'), json_extract(value, '$.name'),
					json_extract(value, '$.serial'), json_extract(value, '$.physicalState'), json_extract(value, '$.functionalState'),
					json_extract(value, '$.reportNumber'), json_extract(value, '$.notes') FROM json_each(?)`,
				)
				.bind(roundId, withIds(body.equipment)),
			db
				.prepare(
					`INSERT INTO round_readings (id, round_id, sort_order, surface, rlu, meets, retest_rlu, retest_meets, third_rlu, third_meets, notes)
					SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.sort'), json_extract(value, '$.surface'),
					json_extract(value, '$.rlu'), json_extract(value, '$.meets'), json_extract(value, '$.retestRlu'),
					json_extract(value, '$.retestMeets'), json_extract(value, '$.thirdRlu'), json_extract(value, '$.thirdMeets'),
					json_extract(value, '$.notes') FROM json_each(?)`,
				)
				.bind(roundId, withIds(body.readings)),
		];
		const done = body.markDone && order.status === "scheduled";
		if (done) statements.push(...markDoneStatements(db, order, doneAtOf(body), user.id));
		await db.batch(statements);
		await audit(c, {
			action: "round.saved",
			entity: "work_order",
			entityId: order.id,
			diff: {
				equipment: body.equipment.length,
				readings: body.readings.length,
				capturedAt: body.capturedAt,
				receivedAt,
				...(done ? { markedDone: true } : {}),
			},
		});
		return c.json({ id: roundId, status: done ? "done" : order.status });
	})
	/** Firma digital de quien entrega, recibe o revisa. Con entrega y recibido, la orden se cierra. */
	.post("/:id/signatures", idempotent, async (c) => {
		const { db, user, order } = await writable(c);
		const body = await readJson(c, roundSignSchema);
		if (order.status === "cancelled")
			throw new ApiError(409, "terminal_state", "La orden está cancelada");
		const round = (await loadRounds(db, [order.id])).get(order.id);
		if (!round)
			throw new ApiError(
				409,
				"round_missing",
				"Primero guarda la ronda",
				"No hay nada por firmar.",
			);
		if (round.signatures.some((s) => s.role === body.role))
			throw new ApiError(409, "already_signed", "Esa firma ya está registrada");
		const gaps = roundGaps(round);
		if (gaps.length > 0)
			throw new ApiError(
				409,
				"round_incomplete",
				"La ronda está incompleta",
				`Falta ${gaps.join(", ")}.`,
			);
		const hash = await contentHash(order.code, round);
		if (hash !== body.contentSha256)
			throw new ApiError(
				409,
				"round_changed",
				"La ronda cambió",
				"El contenido no es el que la persona vio al firmar. Revisa la ronda y firma de nuevo.",
			);
		const receivedAt = new Date().toISOString();
		if (isFutureCapture(body.signedAt, receivedAt))
			throw new ApiError(422, "future_capture", "La hora del teléfono está adelantada");
		if (body.role === "reviewed" && !body.signerId)
			throw new ApiError(
				422,
				"reviewer_required",
				"Elige quién revisa",
				"En «Revisado por» solo firman las personas autorizadas, eligiendo su nombre.",
			);
		const signer = body.signerId ? await registeredSigner(db, body.role, body.signerId) : body;
		const policy = await currentPolicy(db);
		const signed = new Set([...round.signatures.map((s) => s.role), body.role]);
		const closes =
			order.status !== "closed" &&
			transition("done", {
				type: "close",
				delivered: signed.has("delivered"),
				received: signed.has("received"),
			}).ok;
		const statements = [
			db
				.prepare(
					`INSERT INTO round_signatures (id, round_id, role, full_name, job_title, signature_svg, signer_id, content_sha256,
					policy_id, captured_by, signed_at, received_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					uuidv7(),
					round.id,
					body.role,
					signer.fullName,
					signer.jobTitle,
					signer.signatureSvg,
					body.signerId ?? null,
					hash,
					policy?.id ?? null,
					user.id,
					body.signedAt,
					receivedAt,
					user.id,
				),
			db.prepare(`UPDATE rounds SET updated_at = ${NOW} WHERE id = ?`).bind(round.id),
		];
		if (order.status === "scheduled")
			statements.push(...markDoneStatements(db, order, doneAtOf(round), user.id));
		if (closes)
			statements.push(
				db
					.prepare(
						`UPDATE work_orders SET status = 'closed', closed_at = ?, updated_at = ${NOW} WHERE id = ? AND status = 'done'`,
					)
					.bind(receivedAt, order.id),
			);
		await db.batch(statements);
		await audit(c, {
			action: "round.signed",
			entity: "work_order",
			entityId: order.id,
			diff: {
				role: body.role,
				contentSha256: hash,
				closed: closes,
				...(body.signerId ? { signerId: body.signerId } : {}),
			},
		});
		return c.json(
			{
				role: body.role,
				status: closes ? "closed" : order.status === "closed" ? "closed" : "done",
			},
			201,
		);
	})
	/** Anula las firmas de una ronda que todavía no se cierra, para corregirla. */
	.post("/:id/signatures/clear", async (c) => {
		const { db, user, order } = await writable(c);
		const { reason } = await readJson(c, clearSignaturesSchema);
		if (order.status === "closed")
			throw new ApiError(
				409,
				"terminal_state",
				"La ronda está cerrada",
				"Registra la corrección como adenda.",
			);
		await db.batch([
			db
				.prepare(
					`UPDATE round_signatures SET voided_at = ${NOW}, voided_by = ?, void_reason = ?, updated_at = ${NOW}
					WHERE voided_at IS NULL AND round_id = (SELECT id FROM rounds WHERE work_order_id = ?)`,
				)
				.bind(user.id, reason, order.id),
			db.prepare(`UPDATE rounds SET updated_at = ${NOW} WHERE work_order_id = ?`).bind(order.id),
		]);
		await audit(c, {
			action: "round.signatures_voided",
			entity: "work_order",
			entityId: order.id,
			diff: { reason },
		});
		return c.json({ ok: true });
	})
	/** Corrección de una ronda cerrada: se agrega, nunca se reescribe. */
	.post("/:id/addenda", async (c) => {
		const { db, user, order } = await writable(c);
		const body = await readJson(c, addendumSchema);
		if (order.status !== "closed")
			throw new ApiError(
				409,
				"not_closed",
				"La ronda todavía se puede corregir",
				"Las adendas son para rondas cerradas.",
			);
		const id = uuidv7();
		const now = new Date().toISOString();
		await db
			.prepare(
				"INSERT INTO addenda (id, work_order_id, reason, body, signed_by, signed_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
			)
			.bind(id, order.id, body.reason, body.body, user.id, now, user.id)
			.run();
		await audit(c, {
			action: "round.addendum",
			entity: "work_order",
			entityId: order.id,
			diff: { reason: body.reason },
		});
		return c.json({ id }, 201);
	});
