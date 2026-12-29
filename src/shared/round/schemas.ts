import { z } from "zod";
import { hhmmSchema, isoDateSchema } from "../schemas/common.ts";

/** Ronda de actividades de desincrustación (ADR 0029): formato, luminometría y firmas. */

export const ROUND_TITLE = "RONDA ACTIVIDADES DESINCRUSTACIÓN";

export const EQUIPMENT_STATES = ["ok", "fail", "na"] as const;
export type EquipmentState = (typeof EQUIPMENT_STATES)[number];
export const EQUIPMENT_STATE_LABELS: Record<EquipmentState, string> = {
	ok: "OK",
	fail: "Falla",
	na: "N/A",
};

export const SIGNATURE_ROLES = ["delivered", "received", "reviewed"] as const;
export type SignatureRole = (typeof SIGNATURE_ROLES)[number];
export const SIGNATURE_ROLE_LABELS: Record<SignatureRole, string> = {
	delivered: "Entregado por",
	received: "Recibido por",
	reviewed: "Revisado por",
};

/**
 * En qué va la ronda de una orden: sin llenar, por firmar, por revisar (ya firmaron quien entrega y
 * quien recibe) o firmada por los tres.
 */
export const ROUND_STATES = ["none", "draft", "review", "signed"] as const;
export type RoundState = (typeof ROUND_STATES)[number];

const optional = (max: number) =>
	z
		.string()
		.trim()
		.max(max, `Usa máximo ${max} caracteres.`)
		.nullish()
		.transform((v) => v || null);
const rlu = z
	.number({ error: "Escribe el valor medido." })
	.int("Usa un número entero.")
	.min(0, "El valor no puede ser negativo.")
	.max(9_999_999, "El valor es muy alto.");

const state = z
	.enum(EQUIPMENT_STATES)
	.nullish()
	.transform((v) => v ?? null);

export const roundEquipmentSchema = z.object({
	name: z
		.string()
		.trim()
		.min(1, "Escribe el nombre del equipo.")
		.max(120, "El nombre es muy largo."),
	serial: optional(60),
	/** Sin estado mientras no se revisa: la luminometría se puede guardar antes. */
	physicalState: state,
	functionalState: state,
	reportNumber: optional(60),
	notes: optional(300),
});
export type RoundEquipment = z.infer<typeof roundEquipmentSchema>;

export const roundReadingSchema = z
	.object({
		surface: z.string().trim().min(1, "Escribe la superficie.").max(120, "El texto es muy largo."),
		rlu,
		meets: z.boolean({ error: "Indica si cumple." }),
		/** Segunda medición después de limpiar de nuevo una superficie que no cumplió. */
		retestRlu: rlu.nullish().transform((v) => v ?? null),
		retestMeets: z
			.boolean()
			.nullish()
			.transform((v) => v ?? null),
		/** Tercera medición, si la segunda tampoco cumplió. */
		thirdRlu: rlu.nullish().transform((v) => v ?? null),
		thirdMeets: z
			.boolean()
			.nullish()
			.transform((v) => v ?? null),
		notes: optional(300),
	})
	.refine((r) => (r.retestRlu === null) === (r.retestMeets === null), {
		path: ["retestMeets"],
		message: "Indica el valor y si cumple en la segunda medición.",
	})
	.refine((r) => r.retestRlu === null || !r.meets, {
		path: ["retestRlu"],
		message: "Solo se mide de nuevo una superficie que no cumplió.",
	})
	.refine((r) => (r.thirdRlu === null) === (r.thirdMeets === null), {
		path: ["thirdMeets"],
		message: "Indica el valor y si cumple en la tercera medición.",
	})
	.refine((r) => r.thirdRlu === null || r.retestMeets === false, {
		path: ["thirdRlu"],
		message: "Solo se mide por tercera vez si la segunda medición no cumplió.",
	});
export type RoundReading = z.infer<typeof roundReadingSchema>;

export const roundContentSchema = z.object({
	roundDate: isoDateSchema,
	startTime: hhmmSchema.nullable(),
	endTime: hhmmSchema.nullable(),
	/** La escribe la persona; en blanco no impide guardar ni firmar. */
	specificLocation: z.string().trim().max(120, "El texto es muy largo."),
	equipment: z.array(roundEquipmentSchema).max(60, "Máximo 60 equipos por ronda."),
	otherNotes: optional(1500),
	readings: z.array(roundReadingSchema).max(60, "Máximo 60 superficies por ronda."),
	batteryConnected: z.boolean().nullable(),
	batteryReason: optional(300),
});
export type RoundContent = z.infer<typeof roundContentSchema>;

export const roundSaveSchema = roundContentSchema.extend({
	/** Hora del teléfono: una ronda guardada sin conexión llega después (ALCOA+). */
	capturedAt: z.iso.datetime({ error: "La hora de registro no es válida." }),
	/** Marca la orden como realizada al guardar. */
	markDone: z.boolean().default(false),
});
export type RoundSave = z.input<typeof roundSaveSchema>;

/** Un campo por llenar: su ruta en la ronda y cómo se nombra dentro de una frase. */
export interface MissingField {
	field: string;
	text: string;
}

type Signable = Pick<
	RoundContent,
	"startTime" | "endTime" | "batteryConnected" | "batteryReason"
> & {
	equipment: readonly Pick<RoundEquipment, "name" | "physicalState" | "functionalState">[];
};

/** Qué falta para poder firmar la ronda, campo por campo; vacío si está completa. */
export function roundMissing(r: Signable): MissingField[] {
	const missing: MissingField[] = [];
	const add = (field: string, text: string) => missing.push({ field, text });
	if (!r.startTime) add("startTime", "la hora de inicio");
	r.equipment.forEach((e, i) => {
		const states = [
			e.physicalState === null ? { key: "physicalState", text: "físico" } : null,
			e.functionalState === null ? { key: "functionalState", text: "funcional" } : null,
		].filter((s) => s !== null);
		const [first] = states;
		if (first)
			add(
				`equipment.${i}.${first.key}`,
				`el estado ${states.map((s) => s.text).join(" y ")} de ${e.name || `equipo ${i + 1}`}`,
			);
	});
	if (r.batteryConnected === null)
		add("batteryConnected", "si los equipos con batería quedaron conectados");
	if (r.batteryConnected === false && !r.batteryReason?.trim())
		add("batteryReason", "el motivo por el que no quedaron conectados");
	if (!r.endTime) add("endTime", "la hora final");
	else if (r.startTime && r.endTime < r.startTime)
		add("endTime", "una hora final posterior a la de inicio");
	return missing;
}

/** Lo que falta, en palabras; con muchos equipos sin revisar solo nombra los primeros. */
export function roundGaps(r: Signable): string[] {
	const missing = roundMissing(r);
	const equipment = missing.filter((m) => m.field.startsWith("equipment."));
	if (equipment.length <= 3) return missing.map((m) => m.text);
	const more = `el estado de ${equipment.length - 2} equipos más`;
	return missing.flatMap((m) => {
		const at = equipment.indexOf(m);
		return at < 2 ? [m.text] : at === 2 ? [more] : [];
	});
}

type Results = Pick<RoundReading, "meets" | "retestMeets"> &
	Partial<Pick<RoundReading, "thirdMeets">>;
/** ¿La superficie quedó conforme al final? Cuentan la segunda y la tercera medición si existen. */
export const readingMeets = (r: Results) =>
	r.meets || r.retestMeets === true || r.thirdMeets === true;
/** Los valores medidos, en orden. */
export const readingValues = (r: Pick<RoundReading, "rlu" | "retestRlu" | "thirdRlu">): number[] =>
	[r.rlu, r.retestRlu, r.thirdRlu].filter((v) => typeof v === "number");

export type RoundReadingsStatus = "none" | "ok" | "fail";
/** Resultado de la luminometría de una ronda: sin mediciones, todo cumple o algo no cumple. */
export const readingsStatus = (readings: readonly Results[]): RoundReadingsStatus =>
	readings.length === 0 ? "none" : readings.every(readingMeets) ? "ok" : "fail";

/** Texto del estado de un equipo; sin revisar se deja una raya. */
export const equipmentStateLabel = (state: EquipmentState | null) =>
	state === null ? "—" : EQUIPMENT_STATE_LABELS[state];

/** Sugerencia de «Cumple» según el límite configurado; `null` si no hay límite. */
export const suggestMeets = (value: number, limit: number | null): boolean | null =>
	limit === null ? null : value <= limit;

/** Trazo de la firma: solo `<svg>` con `<path>`, como lo generan el recuadro y `trace.ts`. */
export const signatureSvg = z
	.string()
	.max(60_000, "La firma es muy pesada. Bórrala y firma de nuevo.")
	.regex(
		/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[\d. ]+"[^<>]*>(?:<path [^<>]*\/>)+<\/svg>$/,
		"La firma no es válida. Bórrala y firma de nuevo.",
	);

/** Quien entrega y quien revisa eligen su firma de la lista; quien recibe firma a mano (ADR 0048). */
export const usesRegisteredSignature = (role: SignatureRole) => role !== "received";

export const roundSignSchema = z.object({
	role: z.enum(SIGNATURE_ROLES, { error: "Elige quién firma." }),
	fullName: z
		.string()
		.trim()
		.min(5, "Escribe el nombre completo.")
		.max(120, "El nombre es muy largo."),
	jobTitle: optional(80),
	signatureSvg,
	/** Firma registrada elegida de la lista. El servidor toma de ella el nombre y el trazo. */
	signerId: z.string().min(1).max(64).nullish(),
	/** Huella del contenido que la persona vio al firmar. */
	contentSha256: z.string().regex(/^[0-9a-f]{64}$/, "La huella no es válida."),
	accepted: z.literal(true, { error: "Debes aceptar la declaración para firmar." }),
	signedAt: z.iso.datetime(),
});
export type RoundSign = z.input<typeof roundSignSchema>;

export const clearSignaturesSchema = z.object({
	reason: z
		.string()
		.trim()
		.min(5, "Explica por qué se quitan las firmas.")
		.max(300, "Usa máximo 300 caracteres."),
});

/** Solo los campos del formato, en forma canónica, para calcular la huella. */
export const roundHashInput = (orderCode: string, r: RoundContent) => ({
	orderCode,
	roundDate: r.roundDate,
	startTime: r.startTime,
	endTime: r.endTime,
	specificLocation: r.specificLocation,
	equipment: r.equipment.map((e) => ({
		name: e.name,
		serial: e.serial,
		physicalState: e.physicalState,
		functionalState: e.functionalState,
		reportNumber: e.reportNumber,
		notes: e.notes,
	})),
	otherNotes: r.otherNotes,
	readings: r.readings.map((x) => ({
		surface: x.surface,
		rlu: x.rlu,
		meets: x.meets,
		retestRlu: x.retestRlu,
		retestMeets: x.retestMeets,
		// Solo si existe: la huella de lo firmado antes de permitir la tercera medición no cambia.
		...(typeof x.thirdRlu === "number" && { thirdRlu: x.thirdRlu, thirdMeets: x.thirdMeets }),
		notes: x.notes,
	})),
	batteryConnected: r.batteryConnected,
	batteryReason: r.batteryReason,
});
