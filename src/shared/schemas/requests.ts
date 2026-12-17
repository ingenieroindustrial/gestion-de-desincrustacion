import { z } from "zod";
import { orderPlacementFields, windowIssue, windowRefine } from "./work-orders.ts";

/**
 * Solicitudes ad hoc (§4.2): un jefe de servicio pide una desincrustación y la
 * coordinación la aprueba (crea la OD) o la rechaza con un motivo.
 * No se guardan datos de pacientes: el motivo describe la situación, no a la persona.
 */

export const REQUEST_KINDS = ["terminal", "isolation", "outbreak", "request"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

/** Motivo de la solicitud, como lo ve el solicitante. */
export const REQUEST_KIND_LABELS: Record<RequestKind, string> = {
	terminal: "Alta de paciente (terminal)",
	isolation: "Aislamiento",
	outbreak: "Brote",
	request: "Otra (derrame, evento)",
};

export const REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
	pending: "Pendiente",
	approved: "Aprobada",
	rejected: "Rechazada",
};

export const requestCreateSchema = z.object({
	assetId: z.string({ error: "Elija el lugar o equipo." }).min(1, "Elija el lugar o equipo."),
	kind: z.enum(REQUEST_KINDS, { error: "Elija el motivo." }),
	urgent: z.boolean().default(false),
	reason: z
		.string({ error: "Describa qué pasó." })
		.trim()
		.min(5, "Describa qué pasó en al menos 5 caracteres.")
		.max(500, "Use máximo 500 caracteres."),
});
export type RequestCreate = z.infer<typeof requestCreateSchema>;

/** Aprobar = programar la OD en un paso, con la fecha, ventana y asignación elegidas. */
export const requestApproveSchema = orderPlacementFields.refine(windowRefine, windowIssue);
export type RequestApprove = z.infer<typeof requestApproveSchema>;

export const requestRejectSchema = z.object({
	note: z
		.string({ error: "Explique por qué se rechaza." })
		.trim()
		.min(5, "Explique por qué se rechaza en al menos 5 caracteres.")
		.max(300, "Use máximo 300 caracteres."),
});

/**
 * Prioridad que se propone al aprobar: alta si el solicitante la marcó urgente; si no,
 * la normal. Es solo el valor inicial del formulario: la coordinación la cambia.
 */
export const suggestedPriority = (urgent: boolean): 1 | 3 => (urgent ? 1 : 3);
