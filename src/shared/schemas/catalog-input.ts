import { z } from "zod";
import { protocolStepsSchema } from "./catalog.ts";

/**
 * Entradas del catálogo maestro (§4.1), compartidas por los formularios y la API.
 * Las actualizaciones usan `.partial()` de cada esquema de creación.
 */

const name = (label: string, max = 120) =>
	z
		.string({ error: `Escribe ${label}.` })
		.trim()
		.min(2, `Escribe ${label}.`)
		.max(max, `Usa máximo ${max} caracteres.`);
const optionalText = (max = 120) =>
	z
		.string()
		.trim()
		.max(max, `Usa máximo ${max} caracteres.`)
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
	siteId: ref("Elige la sede."),
	name: name("el nombre del piso", 60),
	building: optionalText(60),
	level: z
		.number({ error: "Escribe el nivel como número." })
		.int("Usa un número entero.")
		.min(-10)
		.max(200),
});

/** Los servicios operan 24 horas; la desincrustación tiene su propia jornada (ADR 0034). */
export const unitInput = z.object({
	floorId: ref("Elige el piso."),
	name: name("el nombre del servicio"),
	riskLevel: z.enum(RISK_LEVELS, { error: "Elige el nivel de riesgo." }),
});
export const unitUpdate = unitInput.partial();

export const assetTypeInput = z.object({
	class: z.enum(["room", "equipment"], { error: "Elige si es un espacio o un equipo." }),
	name: name("el nombre del tipo"),
	checkpointTemplateId: z.string().min(1).nullable(),
	protocolId: z.string().min(1).nullable(),
	standardMinutes: z
		.number({ error: "Escribe la duración en minutos." })
		.int("Usa minutos enteros.")
		.min(5, "La duración mínima es 5 minutos.")
		.max(600, "La duración máxima es 600 minutos."),
	/** Ya no se pide en pantalla (ADR 0028); se conserva la columna. */
	requiresBiomedCheck: z.boolean().default(true),
});

/** Grupo de equipos que se revisan y se miden en un área (ADR 0048). */
export const equipmentGroupInput = z.object({
	name: name("el nombre del grupo", 80),
	equipment: z
		.array(name("el nombre del equipo", 80), { error: "Escribe un equipo por línea." })
		.min(1, "Escribe al menos un equipo.")
		.max(40, "Usa máximo 40 equipos por grupo.")
		.refine((list) => new Set(list.map((e) => e.toLowerCase())).size === list.length, {
			message: "Hay equipos repetidos. La cantidad se agrega en la ronda.",
		}),
});
export const equipmentGroupsImport = z.object({
	groups: z
		.array(equipmentGroupInput)
		.min(1, "El archivo no trae áreas con equipos.")
		.max(100, "Usa máximo 100 grupos por archivo."),
});

const assetBase = z.object({
	class: z.enum(["room", "equipment"], { error: "Elige si es un espacio o un equipo." }),
	assetTypeId: ref("Elige el tipo de área."),
	unitId: ref("Elige el servicio."),
	code: z
		.string({ error: "Escribe el código." })
		.trim()
		.toUpperCase()
		.min(2, "Escribe el código.")
		.max(40, "Usa máximo 40 caracteres.")
		.regex(/^[A-Z0-9][A-Z0-9._-]*$/, "Usa letras, números, punto, guion o guion bajo."),
	name: name("el nombre del área"),
	roomId: z.string().min(1).nullable().optional(),
	roomKind: z.enum(ROOM_KIND_VALUES).nullable().optional(),
	bedCount: z.number().int("Usa un número entero.").min(0).max(20).nullable().optional(),
	equipmentGroupId: z.string().min(1).nullable().optional(),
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
	message: "Un espacio no se ubica dentro de otro; un equipo no tiene uso del espacio ni camas.",
	path: ["class"],
};
export const assetInput = assetBase.refine(classFieldsOk, classIssue);
export const assetUpdate = assetBase.partial().refine(classFieldsOk, classIssue);

export const productInput = z.object({
	name: name("el nombre del producto"),
	activeIngredient: name("el principio activo"),
	concentration: optionalText(60),
	contactTimeMin: z.number().int("Usa minutos enteros.").min(0).max(240).nullable().optional(),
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

/** Punto de control en una versión nueva de plantilla. `copyPhotoFrom` conserva la foto de un punto anterior. */
export const checkpointDraft = z.object({
	name: name("el nombre del punto", 80),
	surfaceCategory: z.enum(SURFACE_CATEGORIES, { error: "Elige la categoría de superficie." }),
	copyPhotoFrom: z.string().min(1).nullable().optional(),
});
export const checkpointListInput = z
	.array(checkpointDraft)
	.min(1, "La plantilla necesita al menos un punto.")
	.max(40, "Usa máximo 40 puntos por plantilla.");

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
