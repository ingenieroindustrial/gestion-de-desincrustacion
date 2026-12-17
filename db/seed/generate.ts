/// <reference types="node" />
/**
 * Genera `db/seed/out/seed.sql` con el catálogo de demostración y seis meses de
 * historia sintética (§11). Determinista: la misma semilla produce los mismos datos.
 *
 * Uso: node db/seed/generate.ts [--today 2026-12-16] [--months 6] [--seed 20261216]
 *
 * La historia es inventada a propósito para que el tablero se vea vivo:
 * RLU log-normal, puntos calientes persistentes, mejora tras una "capacitación",
 * novedades, reprocesos y escalamientos. No representa datos reales de la clínica.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { generatePassword } from "../../src/shared/auth/credentials.ts";
import { evaluateReading } from "../../src/shared/bands/evaluate.ts";
import { DEFAULT_ITERATIONS, hashSecret } from "../../src/worker/security/password.ts";
import { weakPin } from "../../src/shared/handover/schemas.ts";
import { workOrderCode } from "../../src/shared/ids.ts";
import { DEFAULT_ISSUE_REASONS, FIELD_SETTING_KEYS } from "../../src/shared/field/settings.ts";
import {
	type ProtocolStep,
	SCHEDULING_SETTING_KEYS,
	protocolStepsSchema,
} from "../../src/shared/schemas/catalog.ts";
import {
	DEMO_USERS,
	EQUIPMENT_TYPES,
	EXAMPLE_KPI_TARGETS,
	EXAMPLE_THRESHOLDS,
	ROLE_NAMES,
	ROOM_CHECKPOINTS,
	ROOM_TYPES,
	SITES,
	UNITS,
	type EquipmentTypeKey,
	type SurfaceCategory,
} from "./catalog-data.ts";

const { values: args } = parseArgs({
	options: {
		today: { type: "string", default: "2026-12-16" },
		months: { type: "string", default: "6" },
		seed: { type: "string", default: "20261216" },
		out: { type: "string", default: "db/seed/out/seed.sql" },
	},
});

const TODAY = args.today as string;
const MONTHS = Number(args.months);
const TRAINING_DATE = addDays(TODAY, -Math.round(MONTHS * 30 * 0.45)); // "capacitación" a mitad del periodo
const MAX_REWORK = 2; // ADR 0011 (configurable)
const NEOGEN = "Neogen Clean-Trace";

// ---------- utilidades deterministas ----------
let state = Number(args.seed) >>> 0;
function rand(): number {
	// mulberry32
	state = (state + 0x6d2b79f5) >>> 0;
	let t = state;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const chance = (p: number) => rand() < p;
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
function normal(): number {
	const u = 1 - rand();
	const v = rand();
	return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const logNormal = (median: number, sigma: number) =>
	Math.max(0, Math.round(median * Math.exp(sigma * normal())));

let idCounter = 0;
const baseMs = Date.parse(`${TODAY}T00:00:00Z`) - MONTHS * 31 * 86_400_000;
function id(): string {
	// UUIDv7 determinista: tiempo creciente + aleatorio de la semilla.
	idCounter++;
	const ms = baseMs + idCounter;
	const hex = ms.toString(16).padStart(12, "0");
	const r = Array.from({ length: 20 }, () => Math.floor(rand() * 16).toString(16)).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${r.slice(0, 3)}-${((parseInt(r[3] as string, 16) & 0x3) | 0x8).toString(16)}${r.slice(4, 7)}-${r.slice(7, 19)}`;
}
function addDays(date: string, days: number): string {
	const d = new Date(`${date}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}
/** Hora local de Bogotá (UTC−5) a ISO UTC. */
const bogota = (date: string, hour: number, minute = 0) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + ((hour + 5) * 60 + minute) * 60_000).toISOString();
const plusMinutes = (iso: string, minutes: number) =>
	new Date(Date.parse(iso) + minutes * 60_000).toISOString();

// ---------- salida SQL ----------
const lines: string[] = [];
function q(v: string | number | boolean | null | undefined): string {
	if (v === null || v === undefined) return "NULL";
	if (typeof v === "boolean") return v ? "1" : "0";
	if (typeof v === "number") return String(v);
	return `'${v.replaceAll("'", "''")}'`;
}
function insert(table: string, row: Record<string, string | number | boolean | null | undefined>) {
	const cols = Object.keys(row);
	lines.push(
		`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((c) => q(row[c])).join(", ")});`,
	);
}
const createdAt = `${addDays(TODAY, -MONTHS * 31 - 1)}T12:00:00.000Z`;

// ---------- roles y usuarios ----------
// Ids estables y OR IGNORE: el administrador inicial de un entorno remoto
// (scripts/bootstrap-admin.ts) puede haber creado ya los roles.
for (const [key, name] of Object.entries(ROLE_NAMES)) {
	lines.push(
		`INSERT OR IGNORE INTO roles (id, key, name) VALUES (${q(`role-${key}`)}, ${q(key)}, ${q(name)});`,
	);
}
/** PIN de 6 dígitos aleatorio que no sea obvio. */
function generatePin(): string {
	for (;;) {
		const n = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
		const pin = String(n % 1_000_000).padStart(6, "0");
		if (!weakPin(pin)) return pin;
	}
}
// Contraseñas de demostración: aleatorias en cada generación (o la de
// SEED_DEMO_PASSWORD) y escritas solo en db/seed/out, que no se versiona.
const demoCredentials: string[] = [];
const userIds: Record<string, string> = {};
for (const u of DEMO_USERS) {
	userIds[u.username] = id();
	const password = process.env.SEED_DEMO_PASSWORD ?? generatePassword();
	// PIN de firma solo para receptores (ADR 0023), también aleatorio y fuera del repositorio.
	const pin = u.roles.includes("receiver") ? generatePin() : "";
	demoCredentials.push(`${u.username}\t${password}\t${u.roles.join(", ")}\t${pin}`);
	insert("users", {
		id: userIds[u.username],
		username: u.username,
		full_name: u.fullName,
		job_title: u.jobTitle,
		password_hash: await hashSecret(password, DEFAULT_ITERATIONS),
		pin_hash: pin ? await hashSecret(pin, DEFAULT_ITERATIONS) : null,
		must_change_password: false,
		active: true,
		created_at: createdAt,
		updated_at: createdAt,
	});
	for (const role of u.roles)
		lines.push(
			`INSERT INTO user_roles (id, user_id, role_id) SELECT ${q(id())}, ${q(userIds[u.username])}, id FROM roles WHERE key = ${q(role)};`,
		);
}
const operators = DEMO_USERS.filter((u) => u.roles.includes("operator")).map(
	(u) => userIds[u.username] as string,
);
const biomedId = userIds["andres.castro"] as string;
const coordinatorId = userIds["laura.gomez"] as string;

// ---------- estructura física ----------
/** Servicios que se programan también domingos y festivos (EJEMPLO, configurable). */
const ALWAYS_OPEN_UNITS = new Set(["urg", "urg_exp", "uci_a", "ucc"]);
const siteIds: Record<string, string> = {};
const floorIds: Record<string, string> = {};
for (const [key, site] of Object.entries(SITES)) {
	siteIds[key] = id();
	insert("sites", {
		id: siteIds[key],
		name: site.name,
		active: true,
		created_at: createdAt,
		updated_at: createdAt,
	});
	for (const [level, floorName] of site.floors) {
		floorIds[`${key}-${level}`] = id();
		insert("floors", {
			id: floorIds[`${key}-${level}`],
			site_id: siteIds[key],
			name: floorName,
			building: "Bloque principal",
			level,
			created_at: createdAt,
			updated_at: createdAt,
		});
	}
}
const unitIds: Record<string, string> = {};
for (const u of UNITS) {
	unitIds[u.key] = id();
	insert("units", {
		id: unitIds[u.key],
		floor_id: floorIds[`${u.site}-${u.floor}`],
		name: u.name,
		risk_level: u.risk,
		// EJEMPLO — ventanas y días de trabajo los define Coordinación (§4.2).
		window_start: u.key === "cir" || u.key === "sa_cir" ? "18:00" : "07:00",
		window_end: u.key === "cir" || u.key === "sa_cir" ? "22:00" : "19:00",
		skip_sundays: !ALWAYS_OPEN_UNITS.has(u.key),
		skip_holidays: !ALWAYS_OPEN_UNITS.has(u.key),
		active: true,
		created_at: createdAt,
		updated_at: createdAt,
	});
}

// ---------- cuadrillas ----------
const crewIds: Record<string, string> = {};
for (const [key, site] of Object.entries(SITES)) {
	crewIds[key] = id();
	insert("crews", {
		id: crewIds[key],
		name: `Cuadrilla ${site.name.replace("Sede ", "")}`,
		site_id: siteIds[key],
		shift: "Día 07:00–19:00",
		shift_start: "07:00",
		shift_end: "19:00",
		work_days: "1,2,3,4,5,6,7",
		capacity_minutes: 1320,
		created_at: createdAt,
		updated_at: createdAt,
	});
}
operators.forEach((op, i) =>
	insert("crew_members", { crew_id: i < 3 ? crewIds.kennedy : crewIds.santa_ana, user_id: op }),
);

// ---------- plantillas y puntos ----------
interface CheckpointRef {
	id: string;
	name: string;
	category: SurfaceCategory;
}
function template(
	name: string,
	points: Array<[string, SurfaceCategory]>,
): { versionId: string; templateId: string; checkpoints: CheckpointRef[] } {
	const templateId = id();
	const versionId = id();
	insert("checkpoint_templates", {
		id: templateId,
		name,
		created_at: createdAt,
		updated_at: createdAt,
	});
	insert("checkpoint_template_versions", {
		id: versionId,
		template_id: templateId,
		version: 1,
		published_at: createdAt,
		created_at: createdAt,
		updated_at: createdAt,
	});
	const checkpoints = points.map(([cpName, category], i) => {
		const cpId = id();
		insert("checkpoints", {
			id: cpId,
			template_version_id: versionId,
			name: cpName,
			surface_category: category,
			sort_order: i + 1,
			created_at: createdAt,
			updated_at: createdAt,
		});
		return { id: cpId, name: cpName, category };
	});
	return { versionId, templateId, checkpoints };
}
const roomTemplate = template("Habitación (EJEMPLO)", ROOM_CHECKPOINTS);
const equipmentTemplates = Object.fromEntries(
	(Object.keys(EQUIPMENT_TYPES) as EquipmentTypeKey[]).map((k) => [
		k,
		template(`${EQUIPMENT_TYPES[k].name} (EJEMPLO)`, EQUIPMENT_TYPES[k].checkpoints),
	]),
) as Record<EquipmentTypeKey, ReturnType<typeof template>>;

// ---------- protocolos y productos (EJEMPLO, §4.1) ----------
function protocol(name: string, steps: ProtocolStep[]): string {
	const protocolId = id();
	insert("protocols", { id: protocolId, name, created_at: createdAt, updated_at: createdAt });
	insert("protocol_versions", {
		id: id(),
		protocol_id: protocolId,
		version: 1,
		steps_json: JSON.stringify(protocolStepsSchema.parse(steps)),
		published_at: createdAt,
		is_example: true,
		created_at: createdAt,
		updated_at: createdAt,
	});
	return protocolId;
}
const batteryStep = (text: string): ProtocolStep => ({
	id: "battery_connected",
	text,
	kind: "yes_no",
	required: true,
	reasonWhenNo: true,
});
const roomProtocolId = protocol("Desincrustación de habitación (EJEMPLO)", [
	{
		id: "waste",
		text: "Retirar residuos y ropa de cama",
		kind: "check",
		required: true,
		reasonWhenNo: false,
	},
	{
		id: "clean",
		text: "Limpiar superficies según el orden del protocolo institucional",
		kind: "check",
		required: true,
		reasonWhenNo: false,
	},
	{
		id: "disinfect",
		text: "Aplicar el desinfectante respetando el tiempo de contacto del producto",
		kind: "check",
		required: true,
		reasonWhenNo: false,
	},
	batteryStep("¿Los equipos con batería quedan conectados?"),
]);
const equipmentProtocolId = protocol("Desincrustación de equipo biomédico (EJEMPLO)", [
	{
		id: "manufacturer",
		text: "Limpiar y desinfectar según el manual del fabricante",
		kind: "check",
		required: true,
		reasonWhenNo: false,
	},
	batteryStep("¿El equipo con batería queda conectado?"),
]);
for (const [name, ingredient, contact] of [
	["Desinfectante de superficies A (EJEMPLO)", "Amonio cuaternario", 10],
	["Desinfectante de superficies B (EJEMPLO)", "Peróxido de hidrógeno", 5],
] as const)
	insert("products", {
		id: id(),
		name,
		active_ingredient: ingredient,
		contact_time_min: contact,
		sanitary_registration: "EJEMPLO",
		is_example: true,
		created_at: createdAt,
		updated_at: createdAt,
	});

// ---------- tipos de activo ----------
const assetTypeIds: Record<string, string> = {};
const assetTypeMinutes: Record<string, number> = {};
for (const [key, rt] of Object.entries(ROOM_TYPES)) {
	assetTypeIds[`room:${key}`] = id();
	assetTypeMinutes[`room:${key}`] = rt.minutes;
	insert("asset_types", {
		id: assetTypeIds[`room:${key}`],
		class: "room",
		name: rt.name,
		checkpoint_template_id: roomTemplate.templateId,
		protocol_id: roomProtocolId,
		standard_minutes: rt.minutes,
		requires_biomed_check: true,
		created_at: createdAt,
		updated_at: createdAt,
	});
}
for (const [key, et] of Object.entries(EQUIPMENT_TYPES)) {
	assetTypeIds[`eq:${key}`] = id();
	assetTypeMinutes[`eq:${key}`] = et.minutes;
	insert("asset_types", {
		id: assetTypeIds[`eq:${key}`],
		class: "equipment",
		name: et.name,
		checkpoint_template_id: equipmentTemplates[key as EquipmentTypeKey].templateId,
		protocol_id: equipmentProtocolId,
		standard_minutes: et.minutes,
		requires_biomed_check: true,
		created_at: createdAt,
		updated_at: createdAt,
	});
}

// ---------- bandas, luminómetros, lotes ----------
const thresholdIds: Record<string, { id: string; passMax: number; cautionMax: number | null }> = {};
for (const t of EXAMPLE_THRESHOLDS) {
	const tid = id();
	thresholdIds[`${t.model}|${t.category}`] = {
		id: tid,
		passMax: t.passMax,
		cautionMax: t.cautionMax,
	};
	insert("threshold_sets", {
		id: tid,
		luminometer_model: t.model,
		surface_category: t.category,
		pass_max: t.passMax,
		caution_max: t.cautionMax,
		version: 1,
		effective_from: createdAt,
		is_example: true,
		created_at: createdAt,
		updated_at: createdAt,
	});
}
const luminometerIds = [id(), id(), id()];
insert("luminometers", {
	id: luminometerIds[0],
	brand: "Neogen",
	model: NEOGEN,
	serial: "CT-DEMO-0001",
	last_verified_at: `${addDays(TODAY, -40)}T14:00:00.000Z`,
	verification_due_at: `${addDays(TODAY, 325)}T14:00:00.000Z`,
	active: true,
	created_at: createdAt,
	updated_at: createdAt,
});
insert("luminometers", {
	id: luminometerIds[1],
	brand: "Neogen",
	model: NEOGEN,
	serial: "CT-DEMO-0002",
	last_verified_at: `${addDays(TODAY, -90)}T14:00:00.000Z`,
	verification_due_at: `${addDays(TODAY, 275)}T14:00:00.000Z`,
	active: true,
	created_at: createdAt,
	updated_at: createdAt,
});
insert("luminometers", {
	id: luminometerIds[2],
	brand: "Hygiena",
	model: "Hygiena EnSURE",
	serial: "HY-DEMO-0001",
	last_verified_at: `${addDays(TODAY, -400)}T14:00:00.000Z`,
	verification_due_at: `${addDays(TODAY, -35)}T14:00:00.000Z`,
	active: true,
	created_at: createdAt,
	updated_at: createdAt,
});
const swabLotIds = [id(), id()];
insert("swab_lots", {
	id: swabLotIds[0],
	brand: "Neogen",
	lot: "UXL-24A118",
	expires_at: `${addDays(TODAY, 120)}T23:59:59.000Z`,
	created_at: createdAt,
	updated_at: createdAt,
});
insert("swab_lots", {
	id: swabLotIds[1],
	brand: "Neogen",
	lot: "UXL-24B207",
	expires_at: `${addDays(TODAY, 240)}T23:59:59.000Z`,
	created_at: createdAt,
	updated_at: createdAt,
});

// ---------- configuración versionada ----------
const settingsRows: Array<[string, unknown]> = [
	["rework.max_attempts", { value: MAX_REWORK, isExample: false, source: "ADR 0011" }],
	["atp.caution_counts_as_pass", { value: true }],
	["atp.segregation_enabled", { value: false, source: "ADR 0004" }],
	["photos.required", { value: false, source: "ADR 0022" }],
	["photos.max_per_order", { value: 4, isExample: true, source: "ADR 0022" }],
	["geolocation.enabled", { value: false }],
	["records.max_backdate_hours", { value: 12, isExample: true, source: "ADR 0022" }],
	["email.enabled", { value: false, source: "ADR 0014" }],
	["auth.force_password_change", { value: true, source: "ADR 0002" }],
	["auth.session_hours", { value: 12, isExample: true, source: "ADR 0015" }],
	["auth.idle_minutes", { value: 120, isExample: true, source: "ADR 0015" }],
	["auth.max_failed_logins", { value: 5, isExample: true, source: "ADR 0015" }],
	["auth.lockout_minutes", { value: 15, isExample: true, source: "ADR 0015" }],
	["auth.password_min_length", { value: 10, isExample: true, source: "ADR 0015" }],
	["kpi.hotspot_min_readings", { value: 20, isExample: true }],
	[
		SCHEDULING_SETTING_KEYS.physicalStates,
		{ value: ["Bueno", "Regular", "Malo"], isExample: true, source: "ADR 0018" },
	],
	[
		SCHEDULING_SETTING_KEYS.functionalStates,
		{ value: ["Funciona", "No funciona", "En mantenimiento"], isExample: true, source: "ADR 0018" },
	],
	[SCHEDULING_SETTING_KEYS.maxBatchWriteShare, { value: 0.5, source: "ADR 0019" }],
	[
		FIELD_SETTING_KEYS.blockingFunctionalStates,
		{ value: ["No funciona"], isExample: true, source: "ADR 0022" },
	],
	[
		FIELD_SETTING_KEYS.issueReasons,
		{ value: DEFAULT_ISSUE_REASONS, isExample: true, source: "§4.3" },
	],
];
// OR IGNORE: la migración 0005 ya pudo sembrar algunas claves (ADR 0022).
for (const [key, value] of settingsRows)
	lines.push(
		`INSERT OR IGNORE INTO settings (key, value_json, version, changed_by, changed_at) VALUES (${q(key)}, ${q(JSON.stringify(value))}, 1, NULL, ${q(createdAt)});`,
	);
for (const [kpi, target] of EXAMPLE_KPI_TARGETS)
	insert("kpi_targets", {
		id: id(),
		kpi_key: kpi,
		unit_id: null,
		target_x1000: Math.round(target * 1000),
		valid_from: createdAt,
		is_example: true,
	});

// ---------- frecuencias (EJEMPLO, ADR 0009) ----------
/** Regla general de 30 días por tipo y, donde el servicio difiere, una regla por servicio. */
const GENERAL_FREQUENCY_DAYS = 30;
for (const typeId of Object.values(assetTypeIds))
	insert("frequency_rules", {
		id: id(),
		asset_type_id: typeId,
		unit_id: "",
		every_days: GENERAL_FREQUENCY_DAYS,
		version: 1,
		effective_from: createdAt,
		is_example: true,
		created_at: createdAt,
		updated_at: createdAt,
	});
for (const u of UNITS) {
	if (u.frequencyDays === GENERAL_FREQUENCY_DAYS) continue;
	const typeKeys = [`room:${u.roomType}`, ...Object.keys(u.equipment).map((k) => `eq:${k}`)];
	for (const typeKey of typeKeys)
		insert("frequency_rules", {
			id: id(),
			asset_type_id: assetTypeIds[typeKey],
			unit_id: unitIds[u.key],
			every_days: u.frequencyDays,
			version: 1,
			effective_from: createdAt,
			is_example: true,
			created_at: createdAt,
			updated_at: createdAt,
		});
}

// ---------- activos ----------
/** Tipo y camas de cada habitación (§4.1). */
const ROOM_KIND: Record<string, { kind: string; beds: number | null }> = {
	individual: { kind: "individual", beds: 1 },
	shared: { kind: "shared", beds: 2 },
	isolation: { kind: "isolation", beds: 1 },
	icu: { kind: "icu", beds: 1 },
	or: { kind: "operating_room", beds: null },
	er_bay: { kind: "emergency_bay", beds: 1 },
};
/** Equipos que viven dentro de una habitación (ADR 0018); el resto no tiene habitación fija. */
const IN_ROOM_EQUIPMENT = new Set<EquipmentTypeKey>(["electric_bed", "incubator"]);
interface AssetRef {
	id: string;
	code: string;
	unitKey: string;
	typeKey: string;
	template: ReturnType<typeof template>;
	frequencyDays: number;
	siteKey: string;
}
const assetsList: AssetRef[] = [];
let roomSeq = 0;
let eqSeq = 0;
for (const u of UNITS) {
	const unitRoomIds: string[] = [];
	let nextRoom = 0;
	for (let i = 1; i <= u.rooms; i++) {
		roomSeq++;
		const code = `HAB-${u.floor}${String(i).padStart(2, "0")}-${u.key.toUpperCase()}`;
		const assetId = id();
		insert("assets", {
			id: assetId,
			class: "room",
			asset_type_id: assetTypeIds[`room:${u.roomType}`],
			unit_id: unitIds[u.key],
			code,
			name: `${ROOM_TYPES[u.roomType]?.name} ${u.floor}${String(i).padStart(2, "0")}`,
			qr_token: id(),
			status: "active",
			isolation_flag: u.roomType === "isolation" && chance(0.3),
			room_kind: ROOM_KIND[u.roomType]?.kind,
			bed_count: ROOM_KIND[u.roomType]?.beds,
			created_at: createdAt,
			updated_at: createdAt,
		});
		unitRoomIds.push(assetId);
		assetsList.push({
			id: assetId,
			code,
			unitKey: u.key,
			typeKey: `room:${u.roomType}`,
			template: roomTemplate,
			frequencyDays: u.frequencyDays,
			siteKey: u.site,
		});
	}
	for (const [eqKey, count] of Object.entries(u.equipment) as Array<[EquipmentTypeKey, number]>) {
		const et = EQUIPMENT_TYPES[eqKey];
		for (let i = 1; i <= count; i++) {
			eqSeq++;
			const code = `EQ-${String(eqSeq).padStart(4, "0")}`;
			const assetId = id();
			insert("assets", {
				id: assetId,
				class: "equipment",
				asset_type_id: assetTypeIds[`eq:${eqKey}`],
				unit_id: unitIds[u.key],
				code,
				name: `${et.name} ${et.model}`,
				qr_token: id(),
				serial: `${et.model}-${String(1000 + eqSeq)}`,
				fixed_asset_number: `AF-${String(50000 + eqSeq)}`,
				brand: et.brand,
				model: et.model,
				criticality: u.risk === "critical" ? "alta" : "media",
				biomed_owner_id: biomedId,
				status: "active",
				// Monitores de UCI y camas o incubadoras quedan ubicados en una habitación (ADR 0018).
				room_id:
					IN_ROOM_EQUIPMENT.has(eqKey) || (eqKey === "monitor" && u.roomType === "icu")
						? unitRoomIds[nextRoom++ % unitRoomIds.length]
						: null,
				created_at: createdAt,
				updated_at: createdAt,
			});
			assetsList.push({
				id: assetId,
				code,
				unitKey: u.key,
				typeKey: `eq:${eqKey}`,
				template: equipmentTemplates[eqKey],
				frequencyDays: u.frequencyDays,
				siteKey: u.site,
			});
		}
	}
}

// ---------- modelo de RLU sintético ----------
/** Puntos calientes persistentes (servicio + punto). Solo para la demo. */
const HOT_SPOTS: Record<string, number> = {
	"hosp5|Grifería del lavamanos": 190,
	"hosp5|Control remoto": 150,
	"uci_a|Teclado de la bomba de infusión": 160,
	"urg|Manija de puerta": 140,
	"sa_hosp|Baranda de cama": 130,
};
function rluMedian(unitKey: string, cp: CheckpointRef, date: string, attempt: number): number {
	const base = { near_patient: 55, high_touch: 70, environmental: 80 }[cp.category];
	const hot = HOT_SPOTS[`${unitKey}|${cp.name}`];
	const afterTraining = date >= TRAINING_DATE;
	let m = hot ?? base;
	if (afterTraining) m *= hot ? 0.62 : 0.75;
	if (attempt > 1) m *= 0.55; // la relimpieza focalizada baja la carga orgánica
	return m;
}

// ---------- historia de OD ----------
interface DailyAgg {
	scheduled: number;
	closed: number;
	onTime: number;
	atpOd: number;
	firstPass: number;
	cpMeasured: number;
	cpPass: number;
	reworkOd: number;
}
const daily = new Map<string, DailyAgg>();
const aggKey = (date: string, a: AssetRef) =>
	`${date}|${unitIds[a.unitKey]}|${assetTypeIds[a.typeKey]}`;
function agg(date: string, a: AssetRef): DailyAgg {
	const k = aggKey(date, a);
	let v = daily.get(k);
	if (!v) {
		v = {
			scheduled: 0,
			closed: 0,
			onTime: 0,
			atpOd: 0,
			firstPass: 0,
			cpMeasured: 0,
			cpPass: 0,
			reworkOd: 0,
		};
		daily.set(k, v);
	}
	return v;
}

const startDate = addDays(TODAY, -MONTHS * 30);
let seq = 0;
const yearSeq: Record<string, number> = {};
const todayOrders: Array<{ id: string; code: string; status: string }> = [];
/** Filas hijas que se escriben después de la OD (llaves foráneas). */
const acceptances: Array<Record<string, string>> = [];
let unfitCheckAt: string | null = null;

for (const asset of assetsList) {
	let date = addDays(startDate, Math.floor(rand() * asset.frequencyDays));
	while (date <= addDays(TODAY, 7)) {
		seq++;
		const year = date.slice(0, 4);
		yearSeq[year] = (yearSeq[year] ?? 0) + 1;
		const code = workOrderCode(Number(year), yearSeq[year] as number);
		const woId = id();
		const windowStart = bogota(date, 7);
		const windowEnd = bogota(date, 19);
		const assignee = pick(operators);
		const crew = crewIds[asset.siteKey];
		const snapshot = JSON.stringify({
			checkpointTemplateVersionId: asset.template.versionId,
			maxReworkAttempts: MAX_REWORK,
			luminometerModel: NEOGEN,
		});
		const isPast = date < TODAY;
		const mark = lines.length; // las filas hijas se escriben después de la OD (llaves foráneas)
		const isToday = date === TODAY;
		let status = "scheduled";
		let reworkCount = 0;
		let extraAttempts = 0;
		let attempt = 1;
		let closedAt: string | null = null;
		const kind = chance(0.06) ? pick(["terminal", "isolation", "request"] as const) : "scheduled";

		if (date > TODAY) {
			status = chance(0.5) ? "assigned" : "scheduled";
		} else if (isPast && chance(0.015)) {
			status = "cancelled";
		} else if (isPast && chance(date >= addDays(TODAY, -7) ? 0.05 : 0.006)) {
			// Casi todas las novedades antiguas ya se reprogramaron; quedan pocas abiertas.
			status = "not_executed";
			agg(date, asset).scheduled++; // cuenta como programada no cumplida
		} else {
			// Ejecución
			agg(date, asset).scheduled++;
			const execStart = plusMinutes(windowStart, 30 + Math.floor(rand() * 560));
			const lateDays = isPast && chance(0.08) ? 1 + Math.floor(rand() * 2) : 0;
			const realStart = plusMinutes(execStart, lateDays * 1440);
			const minutes = Math.max(
				10,
				Math.round((assetTypeMinutes[asset.typeKey] as number) * (0.8 + rand() * 0.6)),
			);

			// Estados abiertos para los días recientes (demo de bandejas y prototipos).
			const recentOpen = isToday || (date >= addDays(TODAY, -2) && chance(0.35));
			let stopAt: string | null = null;
			if (recentOpen) stopAt = pick(["assigned", "pending_atp", "pending_handover"]);
			if (isToday && asset.code.startsWith("HAB-4") && todayOrders.length < 4)
				stopAt = todayOrders.length === 0 ? "pending_atp" : "assigned";

			if (stopAt === "assigned") {
				status = "assigned";
			} else {
				let attemptStart = realStart;
				let measured = 0;
				let passed = 0;
				let firstPass = false;
				let pendingCheckpoints = asset.template.checkpoints;
				let finalStatus = "closed";
				for (attempt = 1; ; attempt++) {
					const finish = plusMinutes(
						attemptStart,
						attempt === 1 ? minutes : Math.round(minutes * 0.3),
					);
					insert("executions", {
						id: id(),
						work_order_id: woId,
						attempt,
						started_at: attemptStart,
						finished_at: finish,
						// ADR 0022: el responsable de Biomédica registra la ejecución.
						executed_by: biomedId,
						scan_method: chance(0.85) ? "qr" : "code",
						captured_at: attemptStart,
						received_at: plusMinutes(attemptStart, 1),
						created_at: attemptStart,
						updated_at: finish,
					});
					if (stopAt === "pending_atp" && attempt === 1) {
						finalStatus = "pending_atp";
						break;
					}
					const failing: CheckpointRef[] = [];
					let t = plusMinutes(finish, 5);
					for (const cp of pendingCheckpoints) {
						const threshold = thresholdIds[`${NEOGEN}|${cp.category}`] as {
							id: string;
							passMax: number;
							cautionMax: number | null;
						};
						const rlu = logNormal(rluMedian(asset.unitKey, cp, date, attempt), 0.75);
						const band = evaluateReading(rlu, threshold);
						t = plusMinutes(t, 1);
						insert("atp_readings", {
							id: id(),
							work_order_id: woId,
							attempt,
							checkpoint_id: cp.id,
							rlu,
							band,
							threshold_set_id: threshold.id,
							luminometer_id: luminometerIds[rand() < 0.6 ? 0 : 1],
							swab_lot_id: date < addDays(TODAY, -90) ? swabLotIds[0] : swabLotIds[1],
							measured_by: biomedId,
							measured_at: t,
							captured_at: t,
							received_at: plusMinutes(t, 2),
							created_at: t,
							updated_at: t,
						});
						measured++;
						if (band === "fail") failing.push(cp);
						else passed++;
					}
					if (attempt === 1) firstPass = failing.length === 0;
					if (failing.length === 0) break;
					if (reworkCount >= MAX_REWORK) {
						// Escalamiento: Coordinación acepta la no conformidad o autoriza un intento extra (ADR 0022).
						if (chance(0.5)) {
							acceptances.push({
								id: id(),
								work_order_id: woId,
								accepted_by: coordinatorId,
								justification: "EJEMPLO: necesidad clínica de la cama",
								accepted_at: plusMinutes(t, 30),
								created_at: plusMinutes(t, 30),
								updated_at: plusMinutes(t, 30),
							});
							break;
						}
						extraAttempts++;
						insert("audit_log", {
							id: id(),
							actor_id: coordinatorId,
							action: "work_order.authorize_extra_attempt",
							entity: "work_order",
							entity_id: woId,
							diff_json: null,
							at: plusMinutes(t, 30),
						});
					}
					reworkCount++;
					pendingCheckpoints = failing;
					attemptStart = plusMinutes(t, 20);
				}
				const a = agg(date, asset);
				if (finalStatus === "closed") {
					a.atpOd++;
					a.cpMeasured += measured;
					a.cpPass += passed;
					if (firstPass) a.firstPass++;
					if (reworkCount > 0) a.reworkOd++;
					if (stopAt === "pending_handover") {
						finalStatus = stopAt;
					} else {
						const unfit =
							asset.typeKey.startsWith("eq:") && date >= addDays(TODAY, -10) && chance(0.03);
						if (unfit) {
							finalStatus = "unfit";
							unfitCheckAt = plusMinutes(attemptStart, 10);
						} else {
							closedAt = plusMinutes(attemptStart, 40 + Math.floor(rand() * 120));
							a.closed++;
							if (closedAt <= windowEnd) a.onTime++;
						}
					}
				}
				status = finalStatus;
			}
		}

		insert("work_orders", {
			id: woId,
			code,
			asset_id: asset.id,
			kind,
			priority: kind === "scheduled" ? 3 : 1,
			scheduled_date: date,
			window_start: windowStart,
			window_end: windowEnd,
			status,
			crew_id: crew,
			assignee_id: status === "scheduled" ? null : assignee,
			attempt,
			rework_count: reworkCount,
			extra_attempts: extraAttempts,
			versions_snapshot_json: snapshot,
			closed_at: closedAt,
			created_at: plusMinutes(windowStart, -7 * 1440),
			updated_at: closedAt ?? windowStart,
		});
		lines.splice(mark, 0, lines.pop() as string);
		for (const row of acceptances.splice(0)) insert("nonconformity_acceptances", row);
		if (unfitCheckAt) {
			insert("equipment_checks", {
				id: id(),
				work_order_id: woId,
				asset_id: asset.id,
				stage: "execution",
				physical_state: "Regular",
				functional_state: "No funciona",
				maintenance_report: `EJEMPLO-${String(seq).padStart(5, "0")}`,
				notes: null,
				unfit: true,
				checked_by: biomedId,
				captured_at: unfitCheckAt,
				received_at: plusMinutes(unfitCheckAt, 1),
				created_at: unfitCheckAt,
				updated_at: unfitCheckAt,
			});
			unfitCheckAt = null;
		}
		if (status === "not_executed") {
			const reason = pick(DEFAULT_ISSUE_REASONS.slice(0, 5));
			const reportedAt = plusMinutes(windowStart, 120);
			insert("issues", {
				id: id(),
				work_order_id: woId,
				reason_code: reason.code,
				reason_label: reason.label,
				detail: null,
				suggested_date: addDays(date, 1),
				reported_by: biomedId,
				captured_at: reportedAt,
				received_at: plusMinutes(reportedAt, 1),
				created_at: reportedAt,
				updated_at: reportedAt,
			});
		}
		if (isToday && (status === "pending_atp" || status === "assigned"))
			todayOrders.push({ id: woId, code, status });

		date = addDays(date, asset.frequencyDays + (chance(0.3) ? (chance(0.5) ? 1 : -1) : 0));
	}
}

// ---------- agregados diarios ----------
for (const [k, v] of daily) {
	const [date, unitId, assetTypeId] = k.split("|");
	const rows: Array<[string, number, number]> = [
		["program_compliance", v.closed, v.scheduled],
		["timeliness", v.onTime, v.closed],
		["atp_first_pass", v.firstPass, v.atpOd],
		["checkpoint_pass", v.cpPass, v.cpMeasured],
		["rework_rate", v.reworkOd, v.atpOd],
	];
	for (const [metric, num, den] of rows) {
		if (den === 0) continue;
		insert("kpi_daily", {
			date,
			unit_id: unitId,
			asset_type_id: assetTypeId,
			crew_id: "",
			metric_key: metric,
			numerator: num,
			denominator: den,
		});
	}
}

mkdirSync("db/seed/out", { recursive: true });
// Consecutivos de los códigos de OD: la API sigue desde el último sembrado.
for (const [year, value] of Object.entries(yearSeq)) {
	insert("sequences", { name: `work_order:${year}`, value });
}

writeFileSync(args.out as string, `${lines.join("\n")}\n`);
writeFileSync(
	"db/seed/out/credenciales-demo.tsv",
	`usuario\tcontraseña\troles\tpin\n${demoCredentials.join("\n")}\n`,
);
const count = (table: string) => lines.filter((l) => l.startsWith(`INSERT INTO ${table} `)).length;
console.log(
	JSON.stringify(
		{
			out: args.out,
			statements: lines.length,
			assets: count("assets"),
			workOrders: count("work_orders"),
			readings: count("atp_readings"),
			kpiDaily: count("kpi_daily"),
			trainingDate: TRAINING_DATE,
			today: todayOrders,
		},
		null,
		2,
	),
);
