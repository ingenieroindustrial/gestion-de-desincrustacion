import { z } from "zod";

/** Esquemas de las adendas y de la política de firma electrónica (ADR 0023 y 0029). */

const text = (min: number, max: number, minMsg: string, maxMsg: string) =>
	z.string().trim().min(min, minMsg).max(max, maxMsg);

export const addendumSchema = z.object({
	reason: text(
		5,
		120,
		"Escriba el motivo de la adenda.",
		"El motivo no puede pasar de 120 caracteres.",
	),
	body: text(
		10,
		2000,
		"Describa la corrección (mínimo 10 caracteres).",
		"La adenda no puede pasar de 2.000 caracteres.",
	),
});
export type Addendum = z.infer<typeof addendumSchema>;

export const signaturePolicySchema = z.object({
	title: text(5, 120, "Escriba el título.", "El título es muy largo."),
	body: text(
		50,
		20_000,
		"El texto de la política es muy corto.",
		"El texto de la política es muy largo.",
	),
	acceptanceText: text(
		20,
		500,
		"Escriba el texto de aceptación.",
		"El texto de aceptación es muy largo.",
	),
});
export type SignaturePolicyInput = z.infer<typeof signaturePolicySchema>;

/** Texto de aceptación que ve quien firma si la política no trae otro. */
export const DEFAULT_ACCEPTANCE_TEXT =
	"Leí el contenido de esta ronda y lo confirmo. Firmo de forma electrónica según la política vigente de la clínica.";
