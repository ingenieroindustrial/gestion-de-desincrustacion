import { z } from "zod";

/** Esquemas de la entrega, la firma y las adendas (ADR 0023). */

export const DOCUMENT_TYPES = [
	{ value: "CC", label: "Cédula de ciudadanía" },
	{ value: "CE", label: "Cédula de extranjería" },
	{ value: "PPT", label: "Permiso por protección temporal" },
	{ value: "PA", label: "Pasaporte" },
	{ value: "TI", label: "Tarjeta de identidad" },
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number]["value"];

export const pinSchema = z.string().regex(/^\d{4,6}$/, "El PIN debe tener de 4 a 6 dígitos.");

/** PIN que no sea obvio: no todos iguales ni una secuencia ascendente o descendente. */
export function weakPin(pin: string): boolean {
	if (/^(\d)\1+$/.test(pin)) return true;
	const digits = pin.split("").map(Number);
	const step = (digits[1] ?? 0) - (digits[0] ?? 0);
	if (Math.abs(step) !== 1) return false;
	return digits.every((d, i) => i === 0 || d - (digits[i - 1] ?? 0) === step);
}

export const setPinSchema = z
	.object({
		currentPassword: z.string().min(1, "Escriba su contraseña actual."),
		pin: pinSchema,
	})
	.refine((v) => !weakPin(v.pin), {
		path: ["pin"],
		message: "Elija un PIN menos obvio: sin dígitos repetidos ni secuencias.",
	});

const text = (min: number, max: number, minMsg: string, maxMsg: string) =>
	z.string().trim().min(min, minMsg).max(max, maxMsg);

export const receiverSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("user"),
		userId: z.string().min(1, "Elija quién recibe."),
		pin: pinSchema,
	}),
	z.object({
		kind: z.literal("external"),
		fullName: text(5, 120, "Escriba el nombre completo.", "El nombre es muy largo."),
		documentType: z.enum(DOCUMENT_TYPES.map((d) => d.value) as [DocumentType, ...DocumentType[]], {
			message: "Elija el tipo de documento.",
		}),
		documentNumber: z
			.string()
			.trim()
			.regex(
				/^[A-Za-z0-9]{4,20}$/,
				"El número de documento debe tener de 4 a 20 letras o dígitos.",
			),
		jobTitle: text(2, 80, "Escriba el cargo.", "El cargo es muy largo."),
		unitName: text(2, 80, "Escriba el servicio.", "El servicio es muy largo."),
	}),
]);
export type Receiver = z.infer<typeof receiverSchema>;

export const SIGNATURE_MAX_SVG = 200_000;
export const SIGNATURE_MAX_PNG_BASE64 = 400_000;

export const signHandoverSchema = z.object({
	receiver: receiverSchema,
	/** El receptor leyó y aceptó el texto de aceptación y la política vigente. */
	accepted: z.literal(true, { message: "El receptor debe aceptar el texto antes de firmar." }),
	policyVersion: z.number().int().positive(),
	signatureSvg: z
		.string()
		.max(SIGNATURE_MAX_SVG, "La firma es demasiado grande.")
		.refine(
			(s) => /^<svg[\s>]/.test(s) && !/<script|on\w+=|href=/i.test(s),
			"La firma no es válida.",
		),
	signaturePngBase64: z
		.string()
		.max(SIGNATURE_MAX_PNG_BASE64, "La firma es demasiado grande.")
		.regex(/^[A-Za-z0-9+/]+={0,2}$/, "La firma no es válida."),
});
export type SignHandover = z.infer<typeof signHandoverSchema>;

export const rejectHandoverSchema = z.object({
	reason: text(
		10,
		500,
		"Explique el motivo del rechazo (mínimo 10 caracteres).",
		"El motivo no puede pasar de 500 caracteres.",
	),
	receiverName: z.string().trim().max(120, "El nombre es muy largo.").optional().nullable(),
});
export type RejectHandover = z.infer<typeof rejectHandoverSchema>;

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

/** Texto de aceptación que ve el receptor antes de firmar si la política no trae otro. */
export const DEFAULT_ACCEPTANCE_TEXT =
	"Recibo a satisfacción la desincrustación descrita en este resumen. Firmo de forma electrónica según la política vigente de la clínica.";
