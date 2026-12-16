import { and, asc, desc, eq, gte, inArray, lte, notInArray, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import {
	assets,
	assetTypes,
	atpReadings,
	checkpoints,
	executions,
	floors,
	luminometers,
	sites,
	swabLots,
	thresholdSets,
	units,
	workOrders,
} from "../../../db/schema/index.ts";
import {
	type Band,
	evaluateAttempt,
	evaluateReading,
	type SurfaceCategory,
} from "../../shared/bands/evaluate.ts";
import { uuidv7 } from "../../shared/ids.ts";
import { transition } from "../../shared/work-order/state-machine.ts";
import type { WorkOrderStatus } from "../../shared/work-order/states.ts";
import { audit } from "../audit.ts";
import { requireAuth, requireRole } from "../auth/middleware.ts";
import type { AppEnv, Database } from "../env.ts";
import { ApiError, readJson } from "../http/problem.ts";

/** Fecha de hoy en Bogotá (AAAA-MM-DD): el turno se organiza en hora local (§5.8). */
export function todayInBogota(now = new Date()): string {
	return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(now);
}

interface Snapshot {
	checkpointTemplateVersionId: string;
	maxReworkAttempts: number;
	luminometerModel: string;
}

/** Orden en que se trabaja el turno: lo que espera acción del operario primero. */
const ACTION_ORDER: Partial<Record<WorkOrderStatus, number>> = {
	rework: 0,
	pending_atp: 1,
	in_progress: 2,
	assigned: 3,
};

const TERMINAL: WorkOrderStatus[] = ["closed", "cancelled"];

async function loadOrder(db: Database, id: string, userId: string) {
	const row = await db
		.select({
			order: workOrders,
			asset: { id: assets.id, code: assets.code, name: assets.name, class: assets.class },
			requiresBiomedCheck: assetTypes.requiresBiomedCheck,
			assetTypeName: assetTypes.name,
			unit: units.name,
			floor: floors.name,
			site: sites.name,
		})
		.from(workOrders)
		.innerJoin(assets, eq(assets.id, workOrders.assetId))
		.innerJoin(assetTypes, eq(assetTypes.id, assets.assetTypeId))
		.innerJoin(units, eq(units.id, assets.unitId))
		.innerJoin(floors, eq(floors.id, units.floorId))
		.innerJoin(sites, eq(sites.id, floors.siteId))
		// Las OD de un lote en preparación no existen para la operación (ADR 0019).
		.where(and(eq(workOrders.id, id), eq(workOrders.staged, false)))
		.get();
	if (!row) throw new ApiError(404, "not_found", "Orden no encontrada");
	if (row.order.assigneeId !== userId) {
		throw new ApiError(
			403,
			"not_assignee",
			"Esta orden no está asignada a usted",
			"Pida a Coordinación que se la asigne.",
		);
	}
	return { ...row, snapshot: JSON.parse(row.order.versionsSnapshotJson) as Snapshot };
}

/** Puntos que se miden en el intento actual: todos, o en reproceso solo los no conformes (§4.4). */
async function checkpointsForAttempt(
	db: Database,
	orderId: string,
	attempt: number,
	templateVersionId: string,
) {
	const all = await db
		.select({
			id: checkpoints.id,
			name: checkpoints.name,
			category: checkpoints.surfaceCategory,
			sortOrder: checkpoints.sortOrder,
		})
		.from(checkpoints)
		.where(eq(checkpoints.templateVersionId, templateVersionId))
		.orderBy(asc(checkpoints.sortOrder))
		.all();
	if (attempt <= 1) return all;
	const previous = await db
		.select({ checkpointId: atpReadings.checkpointId, band: atpReadings.band })
		.from(atpReadings)
		.where(and(eq(atpReadings.workOrderId, orderId), eq(atpReadings.attempt, attempt - 1)))
		.all();
	const failing = new Set(previous.filter((r) => r.band === "fail").map((r) => r.checkpointId));
	return failing.size === 0 ? all : all.filter((cp) => failing.has(cp.id));
}

/** Juego de umbrales vigente (versión más alta ya en vigor) por categoría para un modelo. */
async function thresholdsFor(db: Database, model: string, nowIso: string) {
	const rows = await db
		.select()
		.from(thresholdSets)
		.where(and(eq(thresholdSets.luminometerModel, model), lte(thresholdSets.effectiveFrom, nowIso)))
		.orderBy(desc(thresholdSets.version))
		.all();
	const byCategory = new Map<SurfaceCategory, (typeof rows)[number]>();
	for (const row of rows)
		if (!byCategory.has(row.surfaceCategory)) byCategory.set(row.surfaceCategory, row);
	return byCategory;
}

const AtpBody = z.object({
	luminometerId: z.string().min(1, "Seleccione el luminómetro."),
	swabLotId: z.string().min(1, "Seleccione el lote de hisopos."),
	readings: z
		.array(
			z.object({
				checkpointId: z.string().min(1),
				rlu: z
					.number({ message: "Escriba el valor RLU." })
					.int("El valor RLU debe ser un número entero.")
					.min(0, "El valor RLU no puede ser negativo.")
					.max(999_999, "El valor supera el rango del luminómetro."),
				capturedAt: z.iso.datetime({ message: "Hora de captura no válida." }),
			}),
		)
		.min(1, "Registre al menos una lectura."),
});

/** Ejecución en campo y luminometría (prototipo de la Fase 0; el flujo completo llega en la Fase 2). */
export const fieldRoutes = new Hono<AppEnv>()
	.use(requireAuth, requireRole("operator", "atp_verifier"))
	.get("/shift", async (c) => {
		const db = c.get("db");
		const user = c.get("user");
		const today = todayInBogota();
		const rows = await db
			.select({
				id: workOrders.id,
				code: workOrders.code,
				status: workOrders.status,
				priority: workOrders.priority,
				kind: workOrders.kind,
				scheduledDate: workOrders.scheduledDate,
				windowStart: workOrders.windowStart,
				windowEnd: workOrders.windowEnd,
				attempt: workOrders.attempt,
				reworkCount: workOrders.reworkCount,
				asset: { code: assets.code, name: assets.name, class: assets.class },
				unit: units.name,
				floor: floors.name,
				floorLevel: floors.level,
				site: sites.name,
			})
			.from(workOrders)
			.innerJoin(assets, eq(assets.id, workOrders.assetId))
			.innerJoin(units, eq(units.id, assets.unitId))
			.innerJoin(floors, eq(floors.id, units.floorId))
			.innerJoin(sites, eq(sites.id, floors.siteId))
			.where(
				and(
					eq(workOrders.assigneeId, user.id),
					eq(workOrders.staged, false),
					or(
						eq(workOrders.scheduledDate, today),
						// Pendientes de días anteriores que siguen esperando al operario.
						and(
							gte(workOrders.scheduledDate, `${today.slice(0, 8)}01`),
							inArray(workOrders.status, ["rework", "pending_atp", "in_progress"]),
						),
					),
					notInArray(workOrders.status, TERMINAL),
				),
			)
			.all();
		rows.sort(
			(a, b) =>
				(ACTION_ORDER[a.status] ?? 9) - (ACTION_ORDER[b.status] ?? 9) ||
				a.priority - b.priority ||
				a.floorLevel - b.floorLevel ||
				a.windowStart.localeCompare(b.windowStart),
		);
		return c.json({ date: today, orders: rows });
	})
	.get("/orders/:id", async (c) => {
		const db = c.get("db");
		const { order, asset, unit, floor, site, assetTypeName, requiresBiomedCheck, snapshot } =
			await loadOrder(db, c.req.param("id"), c.get("user").id);
		const nowIso = new Date().toISOString();
		const points = await checkpointsForAttempt(
			db,
			order.id,
			order.attempt,
			snapshot.checkpointTemplateVersionId,
		);
		const thresholds = await thresholdsFor(db, snapshot.luminometerModel, nowIso);

		// Mini serie histórica: últimas lecturas de cada punto en este mismo activo (§4.4).
		const history = points.length
			? await db
					.select({
						checkpointId: atpReadings.checkpointId,
						rlu: atpReadings.rlu,
						measuredAt: atpReadings.measuredAt,
					})
					.from(atpReadings)
					.innerJoin(workOrders, eq(workOrders.id, atpReadings.workOrderId))
					.where(
						and(
							eq(workOrders.assetId, asset.id),
							inArray(
								atpReadings.checkpointId,
								points.map((p) => p.id),
							),
						),
					)
					.orderBy(desc(atpReadings.measuredAt))
					.limit(points.length * 8)
					.all()
			: [];

		const lums = await db
			.select({
				id: luminometers.id,
				serial: luminometers.serial,
				model: luminometers.model,
				verificationDueAt: luminometers.verificationDueAt,
			})
			.from(luminometers)
			.where(and(eq(luminometers.active, true), eq(luminometers.model, snapshot.luminometerModel)))
			.all();
		const lots = await db
			.select({ id: swabLots.id, lot: swabLots.lot, expiresAt: swabLots.expiresAt })
			.from(swabLots)
			.where(gte(swabLots.expiresAt, nowIso))
			.orderBy(asc(swabLots.expiresAt))
			.all();

		return c.json({
			order: {
				id: order.id,
				code: order.code,
				status: order.status,
				attempt: order.attempt,
				reworkCount: order.reworkCount,
				maxReworkAttempts: snapshot.maxReworkAttempts,
				windowStart: order.windowStart,
				windowEnd: order.windowEnd,
				requiresBiomedCheck,
			},
			asset: { ...asset, typeName: assetTypeName, unit, floor, site },
			luminometerModel: snapshot.luminometerModel,
			checkpoints: points.map((p) => {
				const set = thresholds.get(p.category);
				return {
					id: p.id,
					name: p.name,
					category: p.category,
					thresholds: set
						? {
								id: set.id,
								passMax: set.passMax,
								cautionMax: set.cautionMax,
								version: set.version,
								isExample: set.isExample,
							}
						: null,
					history: history
						.filter((h) => h.checkpointId === p.id)
						.slice(0, 7)
						.reverse()
						.map((h) => h.rlu),
				};
			}),
			luminometers: lums.map((l) => ({
				...l,
				verificationOverdue: l.verificationDueAt !== null && l.verificationDueAt < nowIso,
			})),
			swabLots: lots,
		});
	})
	.post("/orders/:id/finish-cleaning", async (c) => {
		const db = c.get("db");
		const user = c.get("user");
		const { order, requiresBiomedCheck, snapshot } = await loadOrder(
			db,
			c.req.param("id"),
			user.id,
		);
		const event =
			order.status === "rework"
				? { type: "finish_rework" as const }
				: { type: "finish_cleaning" as const };
		const result = transition(order.status, event, {
			requiresBiomedCheck,
			reworkCount: order.reworkCount,
			maxReworkAttempts: snapshot.maxReworkAttempts,
			extraAttemptsAuthorized: 0,
		});
		if (!result.ok)
			throw new ApiError(409, result.code, "No se puede finalizar la limpieza", result.message);
		const now = new Date().toISOString();
		await db.batch([
			db
				.update(workOrders)
				.set({ status: result.to, updatedAt: now })
				.where(eq(workOrders.id, order.id)),
			db
				.update(executions)
				.set({ finishedAt: now, updatedAt: now })
				.where(and(eq(executions.workOrderId, order.id), eq(executions.attempt, order.attempt))),
		]);
		await audit(c, {
			action: `work_order.${event.type}`,
			entity: "work_order",
			entityId: order.id,
			diff: { from: order.status, to: result.to },
		});
		return c.json({ status: result.to });
	})
	.post("/orders/:id/atp", async (c) => {
		const body = await readJson(c, AtpBody);
		const db = c.get("db");
		const user = c.get("user");
		const { order, requiresBiomedCheck, snapshot } = await loadOrder(
			db,
			c.req.param("id"),
			user.id,
		);
		if (order.status !== "pending_atp") {
			throw new ApiError(
				409,
				"invalid_transition",
				"La orden no está pendiente de luminometría",
				"Actualice Mi turno para ver su estado actual.",
			);
		}
		const nowIso = new Date().toISOString();

		const expected = await checkpointsForAttempt(
			db,
			order.id,
			order.attempt,
			snapshot.checkpointTemplateVersionId,
		);
		const expectedIds = new Set(expected.map((p) => p.id));
		const sent = new Set(body.readings.map((r) => r.checkpointId));
		if (
			sent.size !== body.readings.length ||
			sent.size !== expectedIds.size ||
			[...sent].some((id) => !expectedIds.has(id))
		) {
			throw new ApiError(
				422,
				"checkpoints_mismatch",
				"Faltan puntos por medir",
				"Registre una lectura por cada punto de control de este intento.",
			);
		}
		const existing = await db
			.select({ id: atpReadings.id })
			.from(atpReadings)
			.where(and(eq(atpReadings.workOrderId, order.id), eq(atpReadings.attempt, order.attempt)))
			.limit(1)
			.get();
		if (existing)
			throw new ApiError(
				409,
				"already_recorded",
				"Este intento ya tiene lecturas",
				"Actualice la orden para ver el resultado.",
			);

		const luminometer = await db
			.select()
			.from(luminometers)
			.where(eq(luminometers.id, body.luminometerId))
			.get();
		if (!luminometer?.active || luminometer.model !== snapshot.luminometerModel) {
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				luminometerId: [
					`Use un luminómetro ${snapshot.luminometerModel}: los RLU no son comparables entre marcas.`,
				],
			});
		}
		if (luminometer.verificationDueAt && luminometer.verificationDueAt < nowIso) {
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				luminometerId: [
					"La verificación de este luminómetro está vencida. Use otro o pida su verificación.",
				],
			});
		}
		const lot = await db.select().from(swabLots).where(eq(swabLots.id, body.swabLotId)).get();
		if (!lot || lot.expiresAt < nowIso) {
			throw new ApiError(422, "validation_failed", "Hay datos por corregir", undefined, {
				swabLotId: ["El lote de hisopos está vencido o no existe. Use un lote vigente."],
			});
		}

		const thresholds = await thresholdsFor(db, snapshot.luminometerModel, nowIso);
		const categoryById = new Map(expected.map((p) => [p.id, p.category]));
		const evaluated = body.readings.map((r) => {
			const set = thresholds.get(categoryById.get(r.checkpointId) as SurfaceCategory);
			if (!set)
				throw new ApiError(
					422,
					"thresholds_missing",
					"No hay bandas configuradas",
					"Calidad debe configurar las bandas de este modelo y categoría.",
				);
			return { ...r, band: evaluateReading(r.rlu, set) as Band, thresholdSetId: set.id };
		});

		const caution = await db.query.settings.findFirst({
			where: (s, { eq: e }) => e(s.key, "atp.caution_counts_as_pass"),
			orderBy: (s, { desc: d }) => d(s.version),
		});
		const cautionCountsAsPass = caution
			? (JSON.parse(caution.valueJson) as { value?: boolean }).value !== false
			: true;
		const attempt = evaluateAttempt(evaluated, { cautionCountsAsPass });
		const result = transition(
			"pending_atp",
			{ type: "record_atp_result", allConforming: attempt.allConforming },
			{
				requiresBiomedCheck,
				reworkCount: order.reworkCount,
				maxReworkAttempts: snapshot.maxReworkAttempts,
				extraAttemptsAuthorized: 0,
			},
		);
		if (!result.ok)
			throw new ApiError(409, result.code, "No se pudo registrar el resultado", result.message);
		const failed = !attempt.allConforming;

		await db.batch([
			db
				.update(workOrders)
				.set({
					status: result.to,
					updatedAt: nowIso,
					...(failed ? { reworkCount: order.reworkCount + 1, attempt: order.attempt + 1 } : {}),
				})
				.where(eq(workOrders.id, order.id)),
			...evaluated.map((r) =>
				db.insert(atpReadings).values({
					id: uuidv7(),
					workOrderId: order.id,
					attempt: order.attempt,
					checkpointId: r.checkpointId,
					rlu: r.rlu,
					band: r.band,
					thresholdSetId: r.thresholdSetId,
					luminometerId: luminometer.id,
					swabLotId: lot.id,
					measuredBy: user.id,
					measuredAt: r.capturedAt,
					capturedAt: r.capturedAt,
					receivedAt: nowIso,
					createdBy: user.id,
				}),
			),
		]);
		await audit(c, {
			action: "work_order.atp_recorded",
			entity: "work_order",
			entityId: order.id,
			diff: {
				attempt: order.attempt,
				from: order.status,
				to: result.to,
				failing: attempt.failingCheckpointIds.length,
			},
		});

		return c.json({
			status: result.to,
			escalated: result.escalated === true,
			attempt: order.attempt,
			allConforming: attempt.allConforming,
			failingCheckpointIds: attempt.failingCheckpointIds,
			cautionCheckpointIds: attempt.cautionCheckpointIds,
			readings: evaluated.map(({ checkpointId, rlu, band }) => ({ checkpointId, rlu, band })),
		});
	});
