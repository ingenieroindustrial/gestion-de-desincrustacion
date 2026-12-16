import { z } from "zod";
import { equipmentStateOptionsSchema, protocolStepsSchema } from "./catalog.ts";
import { hhmmSchema, minutesOfDay, workDaysSchema } from "./common.ts";

/**
 * Entradas del catálogo maestro (§4.1), compartidas por los formularios y la API.
 * Las actualizaciones usan `.partial()` de cada esquema de creación.
 */

const name = (label: string, max = 120) =>
	z
		.string({ error: `Escriba ${label}.` })
		.trim()
		.min(2, `Escriba ${label}.`)
		.max(max, `Use máximo ${max} caracteres.`);
const optionalText = (max = 120) =>
	z
		.string()
		.trim()
		.max(max, `Use máximo ${max} caracteres.`)
		.transform((v) => (v === "" ? null : v))
		.nullable()
		.optional();
const ref = (message: string) => z.string({ error: message }).min(1, message);
const isoDateTime = z.iso.datetime({ offset: true, error: "La fecha no es válida." });

export const RISK_LEVELS = ["critical", "semicritical", "noncritical"] as const;
export const SURFACE_CATEGORIES = ["near_patient", "high_touch", "environmental"] as const;
export const ROOM_KIND_VALUES = [
	"individual",
	"shared",
	"isolation",
	"icu",
	"operating_room",
	"emergency_bay",
	"procedure",
	"other",
] as const;
export const ASSET_STATUSES = ["active", "out_of_service", "retired"] as const;

export const siteInput = z.object({
	name: name("el nombre de la sede"),
	address: optionalText(200),
});

export const floorInput = z.object({
	siteId: ref("Elija la sede."),
	name: name("el nombre del piso", 60),
	building: optionalText(60),
	level: z
		.number({ error: "Escriba el nivel como número." })
		.int("Use un número entero.")
		.min(-10)
		.max(200),
});

const unitBase = z.object({
	floorId: ref("Elija el piso."),
	name: name("el nombre del servicio"),
	riskLevel: z.enum(RISK_LEVELS, { error: "Elija el nivel de riesgo." }),
	windowStart: hhmmSchema,
	windowEnd: hhmmSchema,
	skipSundays: z.boolean(),
	skipHolidays: z.boolean(),
});
const windowOk = (v: { windowStart?: string | undefined; windowEnd?: string | undefined }) =>
	v.windowStart === undefined ||
	v.windowEnd === undefined ||
	minutesOfDay(v.windowEnd) > minutesOfDay(v.windowStart);
const windowIssue = {
	message: "La hora de fin debe ser posterior a la de inicio.",
	path: ["windowEnd"],
};
export const unitInput = unitBase.refine(windowOk, windowIssue);
export const unitUpdate = unitBase.partial().refine(windowOk, windowIssue);

export const assetTypeInput = z.object({
	class: z.enum(["room", "equipment"], { error: "Elija si es habitación o equipo." }),
	name: name("el nombre del tipo"),
	checkpointTemplateId: z.string().min(1).nullable(),
	protocolId: z.string().min(1).nullable(),
	standardMinutes: z
		.number({ error: "Escriba la duración en minutos." })
		.int("Use minutos enteros.")
		.min(5, "La duración mínima es 5 minutos.")
		.max(600, "La duración máxima es 600 minutos."),
	requiresBiomedCheck: z.boolean(),
});

const assetBase = z.object({
	class: z.enum(["room", "equipment"], { error: "Elija si es habitación o equipo." }),
	assetTypeId: ref("Elija el tipo de activo."),
	unitId: ref("Elija el servicio."),
	code: z
		.string({ error: "Escriba el código." })
		.trim()
		.toUpperCase()
		.min(2, "Escriba el código.")
		.max(40, "Use máximo 40 caracteres.")
		.regex(/^[A-Z0-9][A-Z0-9._-]*$/, "Use letras, números, punto, guion o guion bajo."),
	name: name("el nombre del activo"),
	roomId: z.string().min(1).nullable().optional(),
	roomKind: z.enum(ROOM_KIND_VALUES).nullable().optional(),
	bedCount: z.number().int("Use un número entero.").min(0).max(20).nullable().optional(),
	serial: optionalText(80),
	fixedAssetNumber: optionalText(40),
	brand: optionalText(60),
	model: optionalText(60),
	criticality: optionalText(20),
	status: z.enum(ASSET_STATUSES).optional(),
	isolationFlag: z.boolean().optional(),
});
const classFieldsOk = (v: {
	class?: "room" | "equipment" | undefined;
	roomId?: string | null | undefined;
	roomKind?: string | null | undefined;
	bedCount?: number | null | undefined;
}) =>
	v.class === undefined ||
	(v.class === "room" ? !v.roomId : v.roomKind == null && v.bedCount == null);
const classIssue = {
	message: "Una habitación no se ubica en otra; un equipo no tiene tipo de habitación ni camas.",
	path: ["class"],
};
export const assetInput = assetBase.refine(classFieldsOk, classIssue);
export const assetUpdate = assetBase.partial().refine(classFieldsOk, classIssue);

export const productInput = z.object({
	name: name("el nombre del producto"),
	activeIngredient: name("el principio activo"),
	concentration: optionalText(60),
	contactTimeMin: z.number().int("Use minutos enteros.").min(0).max(240).nullable().optional(),
	sanitaryRegistration: optionalText(60),
});

export const luminometerInput = z.object({
	brand: name("la marca", 60),
	model: name("el modelo", 80),
	serial: name("el serial", 80),
	lastVerifiedAt: isoDateTime.nullable().optional(),
	verificationDueAt: isoDateTime.nullable().optional(),
});

export const swabLotInput = z.object({
	brand: name("la marca", 60),
	lot: name("el lote", 60),
	expiresAt: isoDateTime,
});

const crewBase = z.object({
	name: name("el nombre de la cuadrilla", 80),
	siteId: ref("Elija la sede."),
	shift: name("el nombre del turno", 60),
	shiftStart: hhmmSchema,
	shiftEnd: hhmmSchema,
	workDays: workDaysSchema,
	capacityMinutes: z
		.number({ error: "Escriba la capacidad en minutos." })
		.int("Use minutos enteros.")
		.min(30, "La capacidad mínima es 30 minutos.")
		.max(1440, "Un turno no puede superar 1.440 minutos."),
});
const shiftOk = (v: { shiftStart?: string | undefined; shiftEnd?: string | undefined }) =>
	v.shiftStart === undefined ||
	v.shiftEnd === undefined ||
	minutesOfDay(v.shiftEnd) > minutesOfDay(v.shiftStart);
const shiftIssue = {
	message: "La hora de fin debe ser posterior a la de inicio.",
	path: ["shiftEnd"],
};
export const crewInput = crewBase.refine(shiftOk, shiftIssue);
export const crewUpdate = crewBase.partial().refine(shiftOk, shiftIssue);

export const crewMembersInput = z.object({
	userIds: z.array(z.string().min(1)).max(50, "Una cuadrilla admite máximo 50 personas."),
});

/** Punto de control en una versión nueva de plantilla. `copyPhotoFrom` conserva la foto de un punto anterior. */
export const checkpointDraft = z.object({
	name: name("el nombre del punto", 80),
	surfaceCategory: z.enum(SURFACE_CATEGORIES, { error: "Elija la categoría de superficie." }),
	copyPhotoFrom: z.string().min(1).nullable().optional(),
});
export const checkpointListInput = z
	.array(checkpointDraft)
	.min(1, "La plantilla necesita al menos un punto.")
	.max(40, "Use máximo 40 puntos por plantilla.");

export const templateInput = z.object({
	name: name("el nombre de la plantilla"),
	checkpoints: checkpointListInput,
});
export const templateVersionInput = z.object({ checkpoints: checkpointListInput });

export const protocolInput = z.object({
	name: name("el nombre del protocolo"),
	steps: protocolStepsSchema,
});
export const protocolVersionInput = z.object({ steps: protocolStepsSchema });

export const renameInput = z.object({ name: name("el nombre") });

export { equipmentStateOptionsSchema };

/** Textos de interfaz de los valores del catálogo. */
export const RISK_LEVEL_LABELS: Record<(typeof RISK_LEVELS)[number], string> = {
	critical: "Crítico",
	semicritical: "Semicrítico",
	noncritical: "No crítico",
};
export const SURFACE_CATEGORY_LABELS: Record<(typeof SURFACE_CATEGORIES)[number], string> = {
	near_patient: "Cercana al paciente",
	high_touch: "Alto contacto",
	environmental: "Ambiental",
};
export const ROOM_KIND_LABELS: Record<(typeof ROOM_KIND_VALUES)[number], string> = {
	individual: "Individual",
	shared: "Compartida",
	isolation: "Aislamiento",
	icu: "UCI",
	operating_room: "Quirófano",
	emergency_bay: "Cubículo de urgencias",
	procedure: "Procedimientos",
	other: "Otro",
};
export const ASSET_STATUS_LABELS: Record<(typeof ASSET_STATUSES)[number], string> = {
	active: "En servicio",
	out_of_service: "Fuera de servicio",
	retired: "De baja",
};
