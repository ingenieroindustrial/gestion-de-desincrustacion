/**
 * Catálogo de demostración (§11), repartido en las sedes reales Kennedy y Santa Ana
 * (ADR 0008). Todos los activos, códigos, usuarios e historia son ficticios.
 * Ningún valor clínico de este archivo es una regla: umbrales, metas y frecuencias
 * van rotulados como EJEMPLO y se configuran en la app.
 */

export type SurfaceCategory = "near_patient" | "high_touch" | "environmental";
export type RiskLevel = "critical" | "semicritical" | "noncritical";

export interface UnitSeed {
	key: string;
	name: string;
	/** Frecuencia de EJEMPLO en días (ADR 0009): UCI 7, hospitalización 15, resto 30. */
	frequencyDays: number;
	site: "kennedy" | "santa_ana";
	floor: number;
	risk: RiskLevel;
	rooms: number;
	roomType: string;
	/** Equipos por tipo en el servicio. */
	equipment: Partial<Record<EquipmentTypeKey, number>>;
}

export const SITES = {
	kennedy: { name: "Sede Kennedy", floors: [1, 2, 3, 4] },
	santa_ana: { name: "Sede Santa Ana", floors: [1, 2] },
} as const;

export type EquipmentTypeKey =
	| "monitor"
	| "infusion_pump"
	| "ventilator"
	| "defibrillator"
	| "electric_bed"
	| "incubator"
	| "ecg"
	| "crash_cart";

export const ROOM_TYPES: Record<string, { name: string; minutes: number }> = {
	individual: { name: "Habitación individual", minutes: 45 },
	shared: { name: "Habitación compartida", minutes: 60 },
	isolation: { name: "Habitación de aislamiento", minutes: 60 },
	icu: { name: "Cubículo UCI", minutes: 50 },
	or: { name: "Quirófano", minutes: 90 },
	er_bay: { name: "Cubículo de urgencias", minutes: 35 },
};

export const EQUIPMENT_TYPES: Record<
	EquipmentTypeKey,
	{
		name: string;
		brand: string;
		model: string;
		minutes: number;
		checkpoints: Array<[string, SurfaceCategory]>;
	}
> = {
	monitor: {
		name: "Monitor de signos vitales",
		brand: "Lumen",
		model: "VS-500",
		minutes: 20,
		checkpoints: [
			["Pantalla del monitor", "near_patient"],
			["Perillas y botones del monitor", "high_touch"],
			["Cables y sensores", "near_patient"],
		],
	},
	infusion_pump: {
		name: "Bomba de infusión",
		brand: "Fluxa",
		model: "IP-300",
		minutes: 15,
		checkpoints: [
			["Teclado de la bomba de infusión", "high_touch"],
			["Carcasa y soporte", "near_patient"],
		],
	},
	ventilator: {
		name: "Ventilador mecánico",
		brand: "Aerion",
		model: "VM-80",
		minutes: 40,
		checkpoints: [
			["Panel del ventilador", "high_touch"],
			["Brazo articulado y soporte de circuitos", "near_patient"],
			["Manijas de transporte", "high_touch"],
		],
	},
	defibrillator: {
		name: "Desfibrilador",
		brand: "Cardia",
		model: "DF-2",
		minutes: 20,
		checkpoints: [
			["Palas del desfibrilador", "near_patient"],
			["Manijas del desfibrilador", "high_touch"],
			["Panel de control", "high_touch"],
		],
	},
	electric_bed: {
		name: "Cama eléctrica",
		brand: "Somna",
		model: "CE-4",
		minutes: 30,
		checkpoints: [
			["Barandas de la cama", "near_patient"],
			["Control de la cama", "high_touch"],
			["Cabecera y piecera", "near_patient"],
		],
	},
	incubator: {
		name: "Incubadora",
		brand: "Neocare",
		model: "IN-7",
		minutes: 45,
		checkpoints: [
			["Portillos de la incubadora", "high_touch"],
			["Colchón y bandeja", "near_patient"],
			["Panel de control", "high_touch"],
		],
	},
	ecg: {
		name: "Electrocardiógrafo",
		brand: "Ritmo",
		model: "EC-12",
		minutes: 15,
		checkpoints: [
			["Teclado del electrocardiógrafo", "high_touch"],
			["Cables y electrodos reutilizables", "near_patient"],
		],
	},
	crash_cart: {
		name: "Carro de paro",
		brand: "Medicart",
		model: "CP-1",
		minutes: 25,
		checkpoints: [
			["Superficie de trabajo", "high_touch"],
			["Manijas y cajones", "high_touch"],
		],
	},
};

/** Puntos de control de habitaciones (§11). */
export const ROOM_CHECKPOINTS: Array<[string, SurfaceCategory]> = [
	["Baranda de cama", "near_patient"],
	["Control de llamado de enfermería", "near_patient"],
	["Mesa puente", "near_patient"],
	["Mesa de noche", "near_patient"],
	["Interruptor de luz", "high_touch"],
	["Manija de puerta", "high_touch"],
	["Grifería del lavamanos", "environmental"],
	["Descarga del sanitario", "environmental"],
	["Atril", "near_patient"],
	["Control remoto", "high_touch"],
];

export const UNITS: UnitSeed[] = [
	{
		key: "urg",
		frequencyDays: 30,
		name: "Urgencias",
		site: "kennedy",
		floor: 1,
		risk: "critical",
		rooms: 18,
		roomType: "er_bay",
		equipment: {
			monitor: 12,
			infusion_pump: 10,
			defibrillator: 3,
			ecg: 3,
			crash_cart: 2,
			electric_bed: 6,
		},
	},
	{
		key: "uci_a",
		frequencyDays: 7,
		name: "UCI Adultos",
		site: "kennedy",
		floor: 2,
		risk: "critical",
		rooms: 14,
		roomType: "icu",
		equipment: {
			monitor: 14,
			infusion_pump: 20,
			ventilator: 10,
			defibrillator: 2,
			electric_bed: 14,
			crash_cart: 1,
		},
	},
	{
		key: "uci_n",
		frequencyDays: 7,
		name: "UCI Neonatal",
		site: "kennedy",
		floor: 2,
		risk: "critical",
		rooms: 10,
		roomType: "icu",
		equipment: { incubator: 12, monitor: 10, infusion_pump: 8, ventilator: 4, crash_cart: 1 },
	},
	{
		key: "cir",
		frequencyDays: 30,
		name: "Cirugía",
		site: "kennedy",
		floor: 3,
		risk: "critical",
		rooms: 6,
		roomType: "or",
		equipment: { monitor: 6, infusion_pump: 8, ventilator: 6, defibrillator: 2, crash_cart: 1 },
	},
	{
		key: "hosp3",
		frequencyDays: 15,
		name: "Hospitalización 3.er piso",
		site: "kennedy",
		floor: 3,
		risk: "semicritical",
		rooms: 24,
		roomType: "shared",
		equipment: { monitor: 4, infusion_pump: 8, electric_bed: 6, crash_cart: 1 },
	},
	{
		key: "hosp4",
		frequencyDays: 15,
		name: "Hospitalización 4.º piso",
		site: "kennedy",
		floor: 4,
		risk: "semicritical",
		rooms: 24,
		roomType: "individual",
		equipment: { monitor: 4, infusion_pump: 8, electric_bed: 6, crash_cart: 1 },
	},
	{
		key: "gin",
		frequencyDays: 15,
		name: "Ginecobstetricia",
		site: "santa_ana",
		floor: 1,
		risk: "semicritical",
		rooms: 16,
		roomType: "individual",
		equipment: { monitor: 4, infusion_pump: 6, ecg: 1, electric_bed: 4, crash_cart: 1 },
	},
	{
		key: "ped",
		frequencyDays: 15,
		name: "Pediatría",
		site: "santa_ana",
		floor: 1,
		risk: "semicritical",
		rooms: 14,
		roomType: "shared",
		equipment: { monitor: 3, infusion_pump: 5, crash_cart: 1 },
	},
	{
		key: "onc",
		frequencyDays: 15,
		name: "Oncología",
		site: "santa_ana",
		floor: 2,
		risk: "semicritical",
		rooms: 14,
		roomType: "isolation",
		equipment: { monitor: 2, infusion_pump: 8, crash_cart: 1 },
	},
];

/**
 * Bandas de EJEMPLO de §4.4, tal cual las da la especificación.
 * Para Hygiena solo hay valores de "cercanas al paciente" y "áreas comunes";
 * no se inventan bandas de "alto contacto".
 */
export const EXAMPLE_THRESHOLDS: Array<{
	model: string;
	category: SurfaceCategory;
	passMax: number;
	cautionMax: number | null;
}> = [
	{ model: "Neogen Clean-Trace", category: "near_patient", passMax: 250, cautionMax: null },
	{ model: "Neogen Clean-Trace", category: "high_touch", passMax: 250, cautionMax: null },
	{ model: "Neogen Clean-Trace", category: "environmental", passMax: 250, cautionMax: null },
	{ model: "Hygiena EnSURE", category: "near_patient", passMax: 50, cautionMax: 100 },
	{ model: "Hygiena EnSURE", category: "environmental", passMax: 100, cautionMax: 200 },
];

/** Metas de EJEMPLO para que el tablero muestre la comparación (configurables). */
export const EXAMPLE_KPI_TARGETS: Array<[string, number]> = [
	["program_compliance", 0.95],
	["timeliness", 0.9],
	["atp_first_pass", 0.85],
	["checkpoint_pass", 0.92],
	["rework_rate", 0.15],
];

export const ROLE_NAMES: Record<string, string> = {
	admin: "Administrador",
	coordinator: "Coordinación de desincrustación",
	operator: "Operario de desincrustación",
	atp_verifier: "Verificador de luminometría",
	biomedical: "Biomédico",
	receiver: "Receptor",
	quality: "Calidad / Epidemiología",
	management: "Gerencia",
	requester: "Solicitante",
};

/** Usuarios ficticios de ejemplo para cada rol. Las contraseñas se generan en el PR 6. */
export const DEMO_USERS: Array<{
	username: string;
	fullName: string;
	jobTitle: string;
	roles: string[];
}> = [
	{ username: "admin.demo", fullName: "Administrador Demo", jobTitle: "TI", roles: ["admin"] },
	{
		username: "laura.gomez",
		fullName: "Laura Gómez",
		jobTitle: "Coordinadora de desincrustación",
		roles: ["coordinator"],
	},
	{
		username: "carlos.rojas",
		fullName: "Carlos Rojas",
		jobTitle: "Operario",
		roles: ["operator", "atp_verifier"],
	},
	{
		username: "diana.perez",
		fullName: "Diana Pérez",
		jobTitle: "Operaria",
		roles: ["operator", "atp_verifier"],
	},
	{
		username: "jorge.mendez",
		fullName: "Jorge Méndez",
		jobTitle: "Operario",
		roles: ["operator", "atp_verifier"],
	},
	{
		username: "sandra.lopez",
		fullName: "Sandra López",
		jobTitle: "Operaria",
		roles: ["operator", "atp_verifier"],
	},
	{
		username: "andres.castro",
		fullName: "Andrés Castro",
		jobTitle: "Ingeniero biomédico",
		roles: ["biomedical"],
	},
	{
		username: "paola.ruiz",
		fullName: "Paola Ruiz",
		jobTitle: "Jefe de enfermería UCI",
		roles: ["receiver", "requester"],
	},
	{
		username: "maria.torres",
		fullName: "María Torres",
		jobTitle: "Epidemióloga",
		roles: ["quality"],
	},
	{
		username: "gerencia.demo",
		fullName: "Gerencia Demo",
		jobTitle: "Dirección",
		roles: ["management"],
	},
];
