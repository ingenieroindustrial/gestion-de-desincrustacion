import { integer, sqliteTable, text, uniqueIndex, index } from "drizzle-orm/sqlite-core";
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
		level: integer("level").notNull(),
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
		active: integer("active", { mode: "boolean" }).notNull().default(true),
		...timestamps,
	},
	(t) => [index("units_floor_idx").on(t.floorId)],
);

/** Plantillas de puntos de control, versionadas (§4.1). */
export const checkpointTemplates = sqliteTable("checkpoint_templates", {
	id: id(),
	name: text("name").notNull(),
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
	protocolId: text("protocol_id"),
	standardMinutes: integer("standard_minutes").notNull(),
	suggestedFrequencyDays: integer("suggested_frequency_days"),
	requiresBiomedCheck: integer("requires_biomed_check", { mode: "boolean" })
		.notNull()
		.default(true),
	...timestamps,
});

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
		...timestamps,
	},
	(t) => [
		uniqueIndex("assets_code_uq").on(t.code),
		uniqueIndex("assets_qr_uq").on(t.qrToken),
		index("assets_unit_idx").on(t.unitId),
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
	...timestamps,
});
