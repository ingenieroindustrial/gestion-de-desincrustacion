import {
	type AnySQLiteColumn,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { id, timestamps } from "./common.ts";

/** Estructura física: sedes → pisos → servicios (§4.1). Borrado lógico con `active`. */
export const sites = sqliteTable("sites", {
	id: id(),
	name: text("name").notNull(),
	address: text("address"),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

export const floors = sqliteTable(
	"floors",
	{
		id: id(),
		siteId: text("site_id")
			.notNull()
			.references(() => sites.id),
		name: text("name").notNull(),
		building: text("building"),
		level: integer("level").notNull(),
		active: integer("active", { mode: "boolean" }).notNull().default(true),
		...timestamps,
	},
	(t) => [index("floors_site_idx").on(t.siteId)],
);

export const units = sqliteTable(
	"units",
	{
		id: id(),
		floorId: text("floor_id")
			.notNull()
			.references(() => floors.id),
		name: text("name").notNull(),
		riskLevel: text("risk_level", { enum: ["critical", "semicritical", "noncritical"] }).notNull(),
		/** Sin uso desde el ADR 0034: la jornada es la de `round/hours.ts` y el servicio opera 24 horas. */
		windowStart: text("window_start").notNull().default("07:00"),
		windowEnd: text("window_end").notNull().default("19:00"),
		/** Días que el plan masivo evita en este servicio (configurable, §4.2). */
		skipSundays: integer("skip_sundays", { mode: "boolean" }).notNull().default(true),
		skipHolidays: integer("skip_holidays", { mode: "boolean" }).notNull().default(true),
		active: integer("active", { mode: "boolean" }).notNull().default(true),
		...timestamps,
	},
	(t) => [index("units_floor_idx").on(t.floorId)],
);

/** Plantillas de puntos de control, versionadas (§4.1). */
export const checkpointTemplates = sqliteTable("checkpoint_templates", {
	id: id(),
	name: text("name").notNull(),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

export const checkpointTemplateVersions = sqliteTable(
	"checkpoint_template_versions",
	{
		id: id(),
		templateId: text("template_id")
			.notNull()
			.references(() => checkpointTemplates.id),
		version: integer("version").notNull(),
		publishedAt: text("published_at"),
		...timestamps,
	},
	(t) => [uniqueIndex("ctv_template_version_uq").on(t.templateId, t.version)],
);

export const checkpoints = sqliteTable(
	"checkpoints",
	{
		id: id(),
		templateVersionId: text("template_version_id")
			.notNull()
			.references(() => checkpointTemplateVersions.id),
		name: text("name").notNull(),
		surfaceCategory: text("surface_category", {
			enum: ["near_patient", "high_touch", "environmental"],
		}).notNull(),
		referencePhotoKey: text("reference_photo_key"),
		sortOrder: integer("sort_order").notNull(),
		...timestamps,
	},
	(t) => [index("checkpoints_version_idx").on(t.templateVersionId, t.sortOrder)],
);

export const assetTypes = sqliteTable("asset_types", {
	id: id(),
	class: text("class", { enum: ["room", "equipment"] }).notNull(),
	name: text("name").notNull(),
	checkpointTemplateId: text("checkpoint_template_id").references(() => checkpointTemplates.id),
	/** Referencia lógica a `protocols.id` (la columna es de la Fase 0; SQLite no agrega FK sin reconstruir la tabla). */
	protocolId: text("protocol_id"),
	standardMinutes: integer("standard_minutes").notNull(),
	suggestedFrequencyDays: integer("suggested_frequency_days"),
	requiresBiomedCheck: integer("requires_biomed_check", { mode: "boolean" })
		.notNull()
		.default(true),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

/**
 * Equipos que se revisan y se miden en un tipo de área (ADR 0048): «UCI», «Carro de paro»…
 * `equipment` es una lista JSON de nombres.
 */
export const equipmentGroups = sqliteTable("equipment_groups", {
	id: id(),
	name: text("name").notNull().unique(),
	equipment: text("equipment").notNull(),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

export const ROOM_KINDS = [
	"individual",
	"shared",
	"isolation",
	"icu",
	"operating_room",
	"emergency_bay",
	"procedure",
	"other",
] as const;

export const assets = sqliteTable(
	"assets",
	{
		id: id(),
		class: text("class", { enum: ["room", "equipment"] }).notNull(),
		assetTypeId: text("asset_type_id")
			.notNull()
			.references(() => assetTypes.id),
		unitId: text("unit_id")
			.notNull()
			.references(() => units.id),
		code: text("code").notNull(),
		name: text("name").notNull(),
		qrToken: text("qr_token").notNull(),
		serial: text("serial"),
		fixedAssetNumber: text("fixed_asset_number"),
		brand: text("brand"),
		model: text("model"),
		criticality: text("criticality"),
		biomedOwnerId: text("biomed_owner_id"),
		status: text("status", { enum: ["active", "out_of_service", "retired"] })
			.notNull()
			.default("active"),
		isolationFlag: integer("isolation_flag", { mode: "boolean" }).notNull().default(false),
		/** Habitación donde está ubicado un equipo (ADR 0018). Solo para `class = equipment`. */
		roomId: text("room_id").references((): AnySQLiteColumn => assets.id),
		/** Tipo y camas de una habitación (§4.1). Solo para `class = room`. */
		roomKind: text("room_kind", { enum: ROOM_KINDS }),
		bedCount: integer("bed_count"),
		/** Equipos asociados al área para la ronda (ADR 0048). */
		equipmentGroupId: text("equipment_group_id").references(() => equipmentGroups.id),
		/** Borrado lógico del catálogo; `status = retired` es la baja real del activo. */
		active: integer("active", { mode: "boolean" }).notNull().default(true),
		...timestamps,
	},
	(t) => [
		uniqueIndex("assets_code_uq").on(t.code),
		uniqueIndex("assets_qr_uq").on(t.qrToken),
		index("assets_unit_idx").on(t.unitId),
		index("assets_room_idx").on(t.roomId),
	],
);

/** Bandas RLU por modelo de luminómetro y categoría de superficie, versionadas (§4.4). */
export const thresholdSets = sqliteTable(
	"threshold_sets",
	{
		id: id(),
		luminometerModel: text("luminometer_model").notNull(),
		surfaceCategory: text("surface_category", {
			enum: ["near_patient", "high_touch", "environmental"],
		}).notNull(),
		passMax: integer("pass_max").notNull(),
		cautionMax: integer("caution_max"),
		version: integer("version").notNull(),
		effectiveFrom: text("effective_from").notNull(),
		isExample: integer("is_example", { mode: "boolean" }).notNull().default(false),
		...timestamps,
	},
	(t) => [
		uniqueIndex("threshold_model_cat_version_uq").on(
			t.luminometerModel,
			t.surfaceCategory,
			t.version,
		),
	],
);

export const luminometers = sqliteTable("luminometers", {
	id: id(),
	brand: text("brand").notNull(),
	model: text("model").notNull(),
	serial: text("serial").notNull(),
	lastVerifiedAt: text("last_verified_at"),
	verificationDueAt: text("verification_due_at"),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

export const swabLots = sqliteTable("swab_lots", {
	id: id(),
	brand: text("brand").notNull(),
	lot: text("lot").notNull(),
	expiresAt: text("expires_at").notNull(),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

/** Protocolos de limpieza, versionados (§4.1). Los pasos viven en `protocol_versions.steps_json`. */
export const protocols = sqliteTable("protocols", {
	id: id(),
	name: text("name").notNull(),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

export const protocolVersions = sqliteTable(
	"protocol_versions",
	{
		id: id(),
		protocolId: text("protocol_id")
			.notNull()
			.references(() => protocols.id),
		version: integer("version").notNull(),
		/** Lista de pasos validada con `protocolStepsSchema` (src/shared). */
		stepsJson: text("steps_json").notNull(),
		publishedAt: text("published_at"),
		isExample: integer("is_example", { mode: "boolean" }).notNull().default(false),
		...timestamps,
	},
	(t) => [uniqueIndex("pv_protocol_version_uq").on(t.protocolId, t.version)],
);

/** Productos de limpieza y desinfección (§4.1). */
export const products = sqliteTable("products", {
	id: id(),
	name: text("name").notNull(),
	activeIngredient: text("active_ingredient").notNull(),
	concentration: text("concentration"),
	contactTimeMin: integer("contact_time_min"),
	sanitaryRegistration: text("sanitary_registration"),
	isExample: integer("is_example", { mode: "boolean" }).notNull().default(false),
	active: integer("active", { mode: "boolean" }).notNull().default(true),
	...timestamps,
});

/**
 * Frecuencia de desincrustación por tipo de activo y, si aplica, por servicio (ADR 0009).
 * `unit_id = ''` es la regla general del tipo. Versionada: un cambio inserta una versión nueva.
 */
export const frequencyRules = sqliteTable(
	"frequency_rules",
	{
		id: id(),
		assetTypeId: text("asset_type_id")
			.notNull()
			.references(() => assetTypes.id),
		unitId: text("unit_id").notNull().default(""),
		everyDays: integer("every_days").notNull(),
		version: integer("version").notNull(),
		effectiveFrom: text("effective_from").notNull(),
		isExample: integer("is_example", { mode: "boolean" }).notNull().default(false),
		...timestamps,
	},
	(t) => [uniqueIndex("frequency_rules_uq").on(t.assetTypeId, t.unitId, t.version)],
);

/**
 * Ajustes a los festivos de Colombia. Los festivos se calculan con `colombian-holidays`;
 * aquí solo se guardan los que el Administrador agrega (`added`) o desactiva (`disabled`).
 */
export const holidays = sqliteTable(
	"holidays",
	{
		date: text("date").notNull(),
		name: text("name").notNull(),
		kind: text("kind", { enum: ["added", "disabled"] }).notNull(),
		...timestamps,
	},
	(t) => [primaryKey({ columns: [t.date] })],
);
