import { z } from "zod";
import { isoDateSchema } from "../schemas/common.ts";

/** Esquemas del registro de campo de Biomédica (ADR 0022). */

const capturedAt = z.iso.datetime({ message: "Hora de captura no válida." });
const optionalText = (max: number, message: string) =>
	z.string().trim().max(max, message).optional().nullable();

export const equipmentEntrySchema = z.object({
	assetId: z.string().min(1),
	physicalState: z.string().trim().min(1, "Elija el estado físico."),
	functionalState: z.string().trim().min(1, "Elija el estado funcional."),
	maintenanceReport: optionalText(40, "El número de reporte es muy largo."),
	notes: optionalText(500, "Las observaciones no pueden pasar de 500 caracteres."),
});
export type EquipmentEntry = z.infer<typeof equipmentEntrySchema>;

export const registerExecutionSchema = z.object({
	/** Cómo se confirmó el activo: escaneando su QR o buscándolo por código. */
	method: z.enum(["qr", "code"]),
	qrToken: z.string().optional().nullable(),
	capturedAt,
	notes: optionalText(1000, "Las observaciones no pueden pasar de 1.000 caracteres."),
	lateJustification: optionalText(500, "La justificación no puede pasar de 500 caracteres."),
	equipment: z.array(equipmentEntrySchema).max(60),
});
export type RegisterExecution = z.infer<typeof registerExecutionSchema>;

export const reportIssueSchema = z.object({
	reasonCode: z.string().trim().min(1, "Seleccione el motivo de la novedad."),
	detail: optionalText(500, "El detalle no puede pasar de 500 caracteres."),
	suggestedDate: isoDateSchema,
	capturedAt,
	lateJustification: optionalText(500, "La justificación no puede pasar de 500 caracteres."),
});
export type ReportIssue = z.infer<typeof reportIssueSchema>;

export const reworkDoneSchema = z.object({
	capturedAt,
	notes: optionalText(500, "Las observaciones no pueden pasar de 500 caracteres."),
	lateJustification: optionalText(500, "La justificación no puede pasar de 500 caracteres."),
});
export type ReworkDone = z.infer<typeof reworkDoneSchema>;

export const reverifySchema = z.object({
	capturedAt,
	equipment: z.array(equipmentEntrySchema).min(1, "Registre el estado de los equipos."),
});
export type Reverify = z.infer<typeof reverifySchema>;

export const atpSubmissionSchema = z.object({
	luminometerId: z.string().min(1, "Seleccione el luminómetro."),
	swabLotId: z.string().min(1, "Seleccione el lote de hisopos."),
	lateJustification: optionalText(500, "La justificación no puede pasar de 500 caracteres."),
	readings: z
		.array(
			z.object({
				checkpointId: z.string().min(1),
				rlu: z
					.number({ message: "Escriba el valor RLU." })
					.int("El valor RLU debe ser un número entero.")
					.min(0, "El valor RLU no puede ser negativo.")
					.max(999_999, "El valor supera el rango del luminómetro."),
				capturedAt,
			}),
		)
		.min(1, "Registre al menos una lectura."),
});
export type AtpSubmission = z.infer<typeof atpSubmissionSchema>;

export const acceptNonconformitySchema = z.object({
	justification: z
		.string()
		.trim()
		.min(10, "Explique en al menos 10 caracteres por qué se acepta.")
		.max(1000, "La justificación no puede pasar de 1.000 caracteres."),
});

/** Fotos del antes y el después (§4.3): opcionales, comprimidas en el teléfono. */
export const PHOTO_KINDS = ["before", "after"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];
export const PHOTO_KIND_LABELS: Record<PhotoKind, string> = { before: "Antes", after: "Después" };
export const PHOTO_CONTENT_TYPES = ["image/jpeg", "image/webp"] as const;
/** Tamaño máximo de una foto ya comprimida. */
export const PHOTO_MAX_BYTES = 1_500_000;
/** Lado mayor de la foto comprimida, en píxeles. */
export const PHOTO_MAX_SIDE = 1600;

/** Clave privada en R2: plana (sin barras) para que `cf r2` no la codifique. */
export const photoKey = (workOrderId: string, photoId: string) =>
	`evidence-${workOrderId}-${photoId}`;

const SHA256 = /^[0-9a-f]{64}$/;
export const isSha256Hex = (value: string | null | undefined): value is string =>
	typeof value === "string" && SHA256.test(value);

/** Clave de idempotencia de una mutación sin conexión (§8): 8 a 100 caracteres seguros. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,100}$/;
export const isIdempotencyKey = (value: string | null | undefined): value is string =>
	typeof value === "string" && IDEMPOTENCY_KEY.test(value);
