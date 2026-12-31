import { z } from "zod";
import { signatureSvg } from "../round/schemas.ts";

/** Esquemas de las adendas, la política de firma electrónica (ADR 0023 y 0029) y las firmas registradas. */

const text = (min: number, max: number, minMsg: string, maxMsg: string) =>
	z.string().trim().min(min, minMsg).max(max, maxMsg);

export const addendumSchema = z.object({
	reason: text(
		5,
		120,
		"Escribe el motivo de la adenda.",
		"El motivo no puede pasar de 120 caracteres.",
	),
	body: text(
		10,
		2000,
		"Describe la corrección (mínimo 10 caracteres).",
		"La adenda no puede pasar de 2.000 caracteres.",
	),
});
export type Addendum = z.infer<typeof addendumSchema>;

export const signaturePolicySchema = z.object({
	title: text(5, 120, "Escribe el título.", "El título es muy largo."),
	body: text(
		50,
		20_000,
		"El texto de la política es muy corto.",
		"El texto de la política es muy largo.",
	),
	acceptanceText: text(
		20,
		500,
		"Escribe el texto de aceptación.",
		"El texto de aceptación es muy largo.",
	),
});
export type SignaturePolicyInput = z.infer<typeof signaturePolicySchema>;

/** Texto de aceptación que ve quien firma si la política no trae otro. */
export const DEFAULT_ACCEPTANCE_TEXT =
	"Leí el contenido de esta ronda y lo confirmo. Firmo de forma electrónica según la política vigente de la clínica.";

/** Firma registrada de un biomédico (ADR 0048). */
export const signerInput = z.object({
	fullName: z
		.string({ error: "Escribe el nombre completo." })
		.trim()
		.min(5, "Escribe el nombre completo.")
		.max(120, "El nombre es muy largo."),
	jobTitle: z
		.string()
		.trim()
		.max(80, "Usa máximo 80 caracteres.")
		.nullish()
		.transform((v) => v || null),
	signatureSvg,
	/** Puede firmar en «Revisado por» (ADR 0052). Sin este dato, no cambia. */
	canReview: z.boolean().optional(),
});
export const signerUpdate = signerInput.partial();
/** El cargo y el permiso de revisar se quedan como estaban: el Excel solo trae nombre y firma. */
export const signersImport = z.object({
	signers: z
		.array(signerInput.omit({ jobTitle: true, canReview: true }))
		.min(1, "El archivo no trae firmas.")
		.max(60, "Usa máximo 60 firmas por archivo."),
});
