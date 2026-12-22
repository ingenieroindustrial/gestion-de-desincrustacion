/// <reference types="node" />
/**
 * Genera `db/seed/out/seed.sql` con el catálogo de demostración y varios meses de
 * historia sintética (§11). Determinista: la misma semilla y la misma fecha producen los
 * mismos datos.
 *
 * Uso: node db/seed/generate.ts [--today 2026-12-16] [--months 6] [--seed 20261216]
 *
 * La historia es inventada a propósito para que el tablero se vea vivo: una visita al mes
 * por habitación y equipo, luminometría log-normal con superficies críticas persistentes,
 * mejora tras una "capacitación" y algunas visitas vencidas. No representa datos reales.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { generatePassword } from "../../src/shared/auth/credentials.ts";
import { DEFAULT_ITERATIONS, hashSecret } from "../../src/worker/security/password.ts";
import { workOrderCode } from "../../src/shared/ids.ts";
import { clearDailySql, rebuildDailySql } from "../../src/shared/kpi/aggregate.ts";
import {
	type RoundContent,
	type RoundReading,
	roundHashInput,
	SIGNATURE_ROLES,
	type SignatureRole,
} from "../../src/shared/round/schemas.ts";
import { holidaysForYear } from "../../src/shared/scheduling/holidays.ts";
import { proposeMonth, workingDays } from "../../src/shared/scheduling/monthly.ts";
import { SETTINGS } from "../../src/shared/settings/registry.ts";
import { canonicalJson, sha256Hex } from "../../src/shared/signature/canonical.ts";
import { CARRIED_OVER } from "../../src/shared/work-order/states.ts";
import { todayInBogota } from "../../src/shared/work-order/overdue.ts";
import { type ProtocolStep, protocolStepsSchema } from "../../src/shared/schemas/catalog.ts";
import {
	DEMO_USERS,
	EQUIPMENT_TYPES,
	EXAMPLE_KPI_TARGETS,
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
		today: { type: "string", default: todayInBogota() },
		months: { type: "string", default: "6" },
		seed: { type: "string", default: "20261216" },
		out: { type: "string", default: "db/seed/out/seed.sql" },
	},
});

const TODAY = args.today as string;
const MONTHS = Number(args.months);
const TRAINING_DATE = addDays(TODAY, -Math.round(MONTHS * 30 * 0.45)); // "capacitación" a mitad del periodo
/** Límite de EJEMPLO con el que se inventa el «Cumple» de la historia; la app no lo aplica. */
const DEMO_RLU_LIMIT = 250;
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
// Contraseñas de demostración: aleatorias en cada generación (o la de
// SEED_DEMO_PASSWORD) y escritas solo en db/seed/out, que no se versiona.
const demoCredentials: string[] = [];
const userIds: Record<string, string> = {};
for (const u of DEMO_USERS) {
	userIds[u.username] = id();
	const password = process.env.SEED_DEMO_PASSWORD ?? generatePassword();
	demoCredentials.push(`${u.username}\t${password}\t${u.roles.join(", ")}`);
	insert("users", {
		id: userIds[u.username],
		username: u.username,
		full_name: u.fullName,
		job_title: u.jobTitle,
		password_hash: await hashSecret(password, DEFAULT_ITERATIONS),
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
const biomedId = userIds["andres.castro"] as string;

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

// ---------- luminómetros y lotes ----------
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
for (const def of SETTINGS)
	lines.push(
		`INSERT OR IGNORE INTO settings (key, value_json, version, changed_by, changed_at) VALUES (${q(def.key)}, ${q(JSON.stringify({ value: def.defaultValue, isExample: true }))}, 1, NULL, ${q(createdAt)});`,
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
	name: string;
	serial: string | null;
	roomId: string | null;
	floorLevel: number;
	template: ReturnType<typeof template>;
}
const assetsList: AssetRef[] = [];
let eqSeq = 0;
for (const u of UNITS) {
	const unitRoomIds: string[] = [];
	let nextRoom = 0;
	for (let i = 1; i <= u.rooms; i++) {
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
			name: `${ROOM_TYPES[u.roomType]?.name} ${u.floor}${String(i).padStart(2, "0")}`,
			serial: null,
			roomId: null,
			floorLevel: u.floor,
			template: roomTemplate,
		});
	}
	for (const [eqKey, count] of Object.entries(u.equipment) as Array<[EquipmentTypeKey, number]>) {
		const et = EQUIPMENT_TYPES[eqKey];
		for (let i = 1; i <= count; i++) {
			eqSeq++;
			const roomId =
				IN_ROOM_EQUIPMENT.has(eqKey) || (eqKey === "monitor" && u.roomType === "icu")
					? (unitRoomIds[nextRoom++ % unitRoomIds.length] ?? null)
					: null;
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
				room_id: roomId,
				created_at: createdAt,
				updated_at: createdAt,
			});
			assetsList.push({
				id: assetId,
				code,
				unitKey: u.key,
				typeKey: `eq:${eqKey}`,
				name: et.name,
				serial: `${et.model}-${String(1000 + eqSeq)}`,
				roomId,
				floorLevel: u.floor,
				template: equipmentTemplates[eqKey],
			});
		}
	}
}

// ---------- modelo de luminometría sintético ----------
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

// ---------- historia de OD (ADR 0027, 0028 y 0029) ----------
/** Trazo inventado para las firmas de demostración. */
const demoSignature = () => {
	let d = "M20 90";
	for (let x = 45; x <= 300; x += 25) d += ` L${x} ${40 + Math.floor(rand() * 70)}`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 140"><path d="${d}" fill="none" stroke="#0F2340" stroke-width="3"/></svg>`;
};
const SIGNERS: Record<SignatureRole, { name: string; title: string }> = {
	delivered: { name: "Andrés Castro", title: "Ingeniero biomédico" },
	received: { name: "Paola Ruiz", title: "Jefe de enfermería" },
	reviewed: { name: "Laura Gómez", title: "Coordinadora de desincrustación" },
};
const inRoom = new Map<string, AssetRef[]>();
for (const a of assetsList)
	if (a.roomId) inRoom.set(a.roomId, [...(inRoom.get(a.roomId) ?? []), a]);
/** Las OD son de habitaciones y de equipos sin habitación fija (ADR 0018). */
const scheduledAssets = assetsList.filter((a) => a.roomId === null);
const byAsset = new Map(assetsList.map((a) => [a.id, a]));
const lastVisit = new Map<string, string>();

function readingsFor(asset: AssetRef, date: string): RoundReading[] {
	return asset.template.checkpoints.slice(0, 5).map((cp) => {
		const rlu = logNormal(rluMedian(asset.unitKey, cp, date, 1), 0.75);
		const meets = rlu <= DEMO_RLU_LIMIT;
		const retest = meets ? null : logNormal(rluMedian(asset.unitKey, cp, date, 2), 0.6);
		return {
			surface: cp.name,
			rlu,
			meets,
			retestRlu: retest,
			retestMeets: retest === null ? null : retest <= DEMO_RLU_LIMIT,
			notes: null,
		};
	});
}

async function round(asset: AssetRef, orderId: string, code: string, doneAt: string, all: boolean) {
	const local = new Date(Date.parse(doneAt) - 5 * 3_600_000).toISOString();
	const equipment = asset.typeKey.startsWith("eq:") ? [asset] : (inRoom.get(asset.id) ?? []);
	const connected = !chance(0.06);
	const content: RoundContent = {
		roundDate: local.slice(0, 10),
		startTime: new Date(Date.parse(local) - (assetTypeMinutes[asset.typeKey] as number) * 60_000)
			.toISOString()
			.slice(11, 16),
		endTime: local.slice(11, 16),
		specificLocation: asset.name,
		equipment: equipment.map((e) => {
			const fault = chance(0.03);
			return {
				name: e.name.replace(/ [A-Z]+-\d+$/, ""),
				serial: e.serial,
				physicalState: "ok",
				functionalState: fault ? "fail" : "ok",
				reportNumber: fault ? `EJEMPLO-${Math.floor(1000 + rand() * 9000)}` : null,
				notes: fault ? "Se reporta a mantenimiento" : null,
			};
		}),
		otherNotes: null,
		readings: readingsFor(asset, local.slice(0, 10)),
		batteryConnected: connected,
		batteryReason: connected ? null : "Tomacorriente fuera de servicio",
	};
	const roundId = id();
	const stamps = { created_at: doneAt, updated_at: doneAt };
	insert("rounds", {
		id: roundId,
		work_order_id: orderId,
		round_date: content.roundDate,
		start_time: content.startTime,
		end_time: content.endTime,
		specific_location: content.specificLocation,
		other_notes: null,
		battery_connected: connected,
		battery_reason: content.batteryReason,
		filled_by: biomedId,
		captured_at: doneAt,
		received_at: plusMinutes(doneAt, 1),
		...stamps,
	});
	content.equipment.forEach((e, i) =>
		insert("round_equipment", {
			id: id(),
			round_id: roundId,
			sort_order: i,
			name: e.name,
			serial: e.serial,
			physical_state: e.physicalState,
			functional_state: e.functionalState,
			report_number: e.reportNumber,
			notes: e.notes,
		}),
	);
	content.readings.forEach((x, i) =>
		insert("round_readings", {
			id: id(),
			round_id: roundId,
			sort_order: i,
			surface: x.surface,
			rlu: x.rlu,
			meets: x.meets,
			retest_rlu: x.retestRlu,
			retest_meets: x.retestMeets,
			notes: null,
		}),
	);
	const hash = await sha256Hex(canonicalJson(roundHashInput(code, content)));
	const roles = all ? SIGNATURE_ROLES.slice(0, chance(0.6) ? 3 : 2) : SIGNATURE_ROLES.slice(0, 1);
	roles.forEach((role, i) => {
		const at = plusMinutes(doneAt, 4 + i * 6);
		insert("round_signatures", {
			id: id(),
			round_id: roundId,
			role,
			full_name: SIGNERS[role].name,
			job_title: SIGNERS[role].title,
			signature_svg: demoSignature(),
			content_sha256: hash,
			captured_by: biomedId,
			signed_at: at,
			received_at: at,
			created_at: at,
			updated_at: at,
		});
	});
}

const yearSeq: Record<string, number> = {};
const months = Array.from({ length: MONTHS }, (_, i) => {
	const [y, m] = TODAY.split("-").map(Number) as [number, number];
	return new Date(Date.UTC(y, m - MONTHS + i, 1)).toISOString().slice(0, 7);
});
for (const month of months) {
	const from = `${month}-01`;
	const holidays = new Set(holidaysForYear(Number(month.slice(0, 4))).map((h) => h.date));
	const plan = proposeMonth({
		assets: scheduledAssets.map((a) => ({
			id: a.id,
			code: a.code,
			floorLevel: a.floorLevel,
			minutes: assetTypeMinutes[a.typeKey] as number,
			lastVisit: lastVisit.get(a.id) ?? null,
			overdue: false,
		})),
		days: workingDays(month, from, holidays),
	});
	for (const { assetId, date } of plan) {
		const asset = byAsset.get(assetId) as AssetRef;
		const year = date.slice(0, 4);
		yearSeq[year] = (yearSeq[year] ?? 0) + 1;
		const code = workOrderCode(Number(year), yearSeq[year] as number);
		const orderId = id();
		let status = "scheduled";
		let doneAt: string | null = null;
		let cancelReason: string | null = null;
		const current = month === TODAY.slice(0, 7);
		if (date < TODAY) {
			if (chance(0.01)) {
				status = "cancelled";
				cancelReason = "EJEMPLO: habitación en obra";
			} else if (chance(current ? 0.07 : 0.03)) {
				// No se hizo: en el mes en curso sigue vencida; en los anteriores pasó al siguiente.
				if (!current) {
					status = "cancelled";
					cancelReason = CARRIED_OVER;
				}
			} else {
				const late = chance(0.08) ? addDays(date, 1) : date;
				doneAt = bogota(
					late < TODAY ? late : date,
					8 + Math.floor(rand() * 9),
					Math.floor(rand() * 60),
				);
				status = date < addDays(TODAY, -3) || chance(0.5) ? "closed" : "done";
			}
		}
		insert("work_orders", {
			id: orderId,
			code,
			asset_id: asset.id,
			kind: "scheduled",
			priority: 3,
			scheduled_date: date,
			window_start: bogota(date, 7),
			window_end: bogota(date, 19),
			status,
			attempt: 1,
			rework_count: 0,
			extra_attempts: 0,
			versions_snapshot_json: "{}",
			cancel_reason: cancelReason,
			done_at: doneAt,
			done_by: doneAt ? biomedId : null,
			closed_at: status === "closed" ? plusMinutes(doneAt as string, 16) : null,
			created_at: bogota(from, 7),
			updated_at: doneAt ?? bogota(from, 7),
		});
		if (doneAt) {
			lastVisit.set(asset.id, date);
			// Una realizada reciente puede seguir sin ronda o con una sola firma.
			if (status === "closed" || chance(0.6))
				await round(asset, orderId, code, doneAt, status === "closed");
		}
	}
}

// ---------- agregados diarios ----------
// La misma SQL del recálculo incremental (ADR 0024): D1 los calcula a partir de las OD sembradas.
lines.push(`${clearDailySql("all")};`);
lines.push(`${rebuildDailySql("all").replace(/\s*\n\s*/g, " ")};`);
lines.push("DELETE FROM kpi_dirty;");

mkdirSync("db/seed/out", { recursive: true });
// Consecutivos de los códigos de OD: la API sigue desde el último sembrado.
for (const [year, value] of Object.entries(yearSeq)) {
	insert("sequences", { name: `work_order:${year}`, value });
}

writeFileSync(args.out as string, `${lines.join("\n")}\n`);
writeFileSync(
	"db/seed/out/credenciales-demo.tsv",
	`usuario\tcontraseña\troles\n${demoCredentials.join("\n")}\n`,
);
const count = (table: string) => lines.filter((l) => l.startsWith(`INSERT INTO ${table} `)).length;
console.log(
	JSON.stringify(
		{
			out: args.out,
			statements: lines.length,
			assets: count("assets"),
			workOrders: count("work_orders"),
			readings: count("round_readings"),
			trainingDate: TRAINING_DATE,
			today: TODAY,
		},
		null,
		2,
	),
);
