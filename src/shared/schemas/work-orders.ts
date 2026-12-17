import { z } from "zod";
import { WORK_ORDER_STATUSES } from "../work-order/states.ts";
import { hhmmSchema, isoDateSchema, minutesOfDay } from "./common.ts";
import { WORK_ORDER_KINDS } from "./scheduling.ts";

/**
 * Programación manual y acciones masivas (§4.2). Las fechas de calendario van en
 * AAAA-MM-DD y las horas en HH:MM de Bogotá; el servidor guarda instantes UTC.
 */

/** Bogotá no tiene horario de verano: UTC−5 todo el año. */
const BOGOTA_OFFSET = "-05:00";

/** Instante UTC (ISO 8601) de una fecha y hora locales de Bogotá. */
export function bogotaInstant(date: string, hhmm: string): string {
	return new Date(`${date}T${hhmm}:00${BOGOTA_OFFSET}`).toISOString();
}

/** Hora HH:MM de Bogotá de un instante UTC. */
export function bogotaHhmm(iso: string): string {
	const d = new Date(new Date(iso).getTime() - 5 * 3_600_000);
	return d.toISOString().slice(11, 16);
}

/** Suma días a una fecha AAAA-MM-DD. */
export function addDays(date: string, days: number): string {
	const d = new Date(`${date}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

export const windowRefine = <
	T extends { windowStart?: string | undefined; windowEnd?: string | undefined },
>(
	v: T,
) =>
	v.windowStart === undefined ||
	v.windowEnd === undefined ||
	minutesOfDay(v.windowEnd) > minutesOfDay(v.windowStart);
export const windowIssue = {
	message: "La hora de fin debe ser posterior a la de inicio.",
	path: ["windowEnd"],
};

const notes = z.string().trim().max(500, "Use máximo 500 caracteres.").nullable().optional();
const reason = z
	.string({ error: "Indique el motivo." })
	.trim()
	.min(3, "Indique el motivo.")
	.max(300, "Use máximo 300 caracteres.");

export const PRIORITIES = [1, 2, 3] as const;
export const PRIORITY_LABELS: Record<(typeof PRIORITIES)[number], string> = {
	1: "Alta",
	2: "Media",
	3: "Normal",
};
const priority = z.union([z.literal(1), z.literal(2), z.literal(3)], {
	error: "Elija la prioridad.",
});

/** OD manual. Sin ventana, se usa la del servicio del activo. */
/** Programación de una OD: fecha, ventana, prioridad y asignación (sin activo ni tipo). */
export const orderPlacementFields = z.object({
	scheduledDate: isoDateSchema,
	windowStart: hhmmSchema.optional(),
	windowEnd: hhmmSchema.optional(),
	priority: priority.default(3),
	crewId: z.string().min(1).nullable().optional(),
	assigneeId: z.string().min(1).nullable().optional(),
	notes,
});

export const workOrderCreateSchema = orderPlacementFields
	.extend({
		assetId: z.string({ error: "Elija el activo." }).min(1, "Elija el activo."),
		kind: z.enum(WORK_ORDER_KINDS, { error: "Elija el tipo de orden." }),
	})
	.refine(windowRefine, windowIssue);
export type WorkOrderCreate = z.infer<typeof workOrderCreateSchema>;

/** Cambios que no son de estado; solo antes de que la OD empiece. */
export const workOrderUpdateSchema = z
	.object({
		scheduledDate: isoDateSchema.optional(),
		windowStart: hhmmSchema.optional(),
		windowEnd: hhmmSchema.optional(),
		priority: priority.optional(),
		notes,
	})
	.refine(windowRefine, windowIssue)
	.refine((v) => Object.values(v).some((x) => x !== undefined), "No hay cambios.");

export const assignSchema = z
	.object({
		crewId: z.string().min(1).nullable().optional(),
		assigneeId: z.string().min(1).nullable().optional(),
	})
	.refine((v) => Boolean(v.crewId || v.assigneeId), "Elija una cuadrilla o un operario.");

export const cancelSchema = z.object({ reason });

export const rescheduleSchema = z
	.object({
		scheduledDate: isoDateSchema,
		windowStart: hhmmSchema.optional(),
		windowEnd: hhmmSchema.optional(),
	})
	.refine(windowRefine, windowIssue);

export const BULK_MAX = 500;

export const bulkActionSchema = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("reassign"),
		crewId: z.string().min(1).nullable(),
		assigneeId: z.string().min(1).nullable(),
	}),
	z.object({
		action: z.literal("move"),
		days: z
			.number({ error: "Indique cuántos días." })
			.int("Use días enteros.")
			.min(-60, "Mueva máximo 60 días.")
			.max(60, "Mueva máximo 60 días.")
			.refine((d) => d !== 0, "Indique cuántos días."),
	}),
	z
		.object({ action: z.literal("window"), windowStart: hhmmSchema, windowEnd: hhmmSchema })
		.refine(windowRefine, windowIssue),
	z.object({ action: z.literal("cancel"), reason }),
]);

export const bulkRequestSchema = z.intersection(
	z.object({
		ids: z
			.array(z.string().min(1))
			.min(1, "Seleccione al menos una orden.")
			.max(BULK_MAX, `Seleccione máximo ${BULK_MAX} órdenes por acción.`),
	}),
	bulkActionSchema,
);
export type BulkRequest = z.infer<typeof bulkRequestSchema>;

export const BULK_ACTION_LABELS = {
	reassign: "Reasignar",
	move: "Mover días",
	window: "Cambiar ventana",
	cancel: "Cancelar",
} as const;

/** Filtros de la tabla de programación; también es el contenido de un filtro guardado. */
export const workOrderQuerySchema = z.object({
	siteId: z.string().min(1).optional(),
	unitId: z.string().min(1).optional(),
	crewId: z.string().min(1).optional(),
	statuses: z.array(z.enum(WORK_ORDER_STATUSES)).max(12).optional(),
	kind: z.enum(WORK_ORDER_KINDS).optional(),
	from: isoDateSchema.optional(),
	to: isoDateSchema.optional(),
	q: z.string().trim().max(60).optional(),
	unassigned: z.boolean().optional(),
	sort: z.enum(["date", "code", "asset", "status"]).default("date"),
	dir: z.enum(["asc", "desc"]).default("asc"),
});
export type WorkOrderQuery = z.infer<typeof workOrderQuerySchema>;

export const savedFilterSchema = z.object({
	view: z.enum(["schedule"]),
	name: z.string().trim().min(2, "Escriba un nombre.").max(60, "Use máximo 60 caracteres."),
	query: workOrderQuerySchema,
});
