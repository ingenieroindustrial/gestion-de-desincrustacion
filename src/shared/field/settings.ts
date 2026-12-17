/**
 * Configuración del registro de campo (ADR 0018 y 0022). Todo es configurable y
 * versionado en `settings`; los valores por defecto son ejemplos, no reglas clínicas.
 */
export const FIELD_SETTING_KEYS = {
	issueReasons: "issues.reasons",
	physicalStates: "equipment.physical_states",
	functionalStates: "equipment.functional_states",
	blockingFunctionalStates: "equipment.blocking_functional_states",
	photosRequired: "photos.required",
	photosMaxPerOrder: "photos.max_per_order",
	maxBackdateHours: "records.max_backdate_hours",
	maxReworkAttempts: "rework.max_attempts",
	cautionCountsAsPass: "atp.caution_counts_as_pass",
} as const;

export interface IssueReason {
	code: string;
	label: string;
}

export interface FieldSettings {
	issueReasons: IssueReason[];
	physicalStates: string[];
	functionalStates: string[];
	blockingFunctionalStates: string[];
	photosRequired: boolean;
	photosMaxPerOrder: number;
	maxBackdateHours: number;
	maxReworkAttempts: number;
	cautionCountsAsPass: boolean;
}

/** Motivos de novedad de §4.3 (EJEMPLO, configurables). */
export const DEFAULT_ISSUE_REASONS: IssueReason[] = [
	{ code: "room_occupied", label: "Habitación ocupada" },
	{ code: "patient_isolation", label: "Paciente en aislamiento" },
	{ code: "equipment_in_use", label: "Equipo en uso" },
	{ code: "missing_supplies", label: "Falta de insumos" },
	{ code: "access_denied", label: "Acceso negado" },
	{ code: "other", label: "Otro" },
];

export const FIELD_DEFAULTS: FieldSettings = {
	issueReasons: DEFAULT_ISSUE_REASONS,
	physicalStates: ["Bueno", "Regular", "Malo"],
	functionalStates: ["Funciona", "No funciona", "En mantenimiento"],
	blockingFunctionalStates: ["No funciona"],
	photosRequired: false,
	photosMaxPerOrder: 4,
	maxBackdateHours: 12,
	maxReworkAttempts: 2,
	cautionCountsAsPass: true,
};

const isStringList = (v: unknown): v is string[] =>
	Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && x.trim() !== "");

const isReasonList = (v: unknown): v is IssueReason[] =>
	Array.isArray(v) &&
	v.length > 0 &&
	v.every(
		(x) =>
			typeof x === "object" &&
			x !== null &&
			typeof (x as IssueReason).code === "string" &&
			typeof (x as IssueReason).label === "string",
	);

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/**
 * Lee la versión vigente (la más alta) de cada clave; si falta o es inválida usa el valor por defecto.
 */
export function readFieldSettings(
	rows: ReadonlyArray<{ key: string; valueJson: string; version: number }>,
): FieldSettings {
	const latest = new Map<string, { version: number; value: unknown }>();
	for (const row of rows) {
		const current = latest.get(row.key);
		if (current && current.version >= row.version) continue;
		let value: unknown;
		try {
			value = (JSON.parse(row.valueJson) as { value?: unknown }).value;
		} catch {
			value = undefined;
		}
		latest.set(row.key, { version: row.version, value });
	}
	const get = (key: string) => latest.get(key)?.value;
	const K = FIELD_SETTING_KEYS;
	const D = FIELD_DEFAULTS;
	const pick = <T>(key: string, guard: (v: unknown) => v is T, fallback: T): T => {
		const v = get(key);
		return guard(v) ? v : fallback;
	};
	const isBool = (v: unknown): v is boolean => typeof v === "boolean";
	const isPositive = (v: unknown): v is number => isCount(v) && v > 0;
	return {
		issueReasons: pick(K.issueReasons, isReasonList, D.issueReasons),
		physicalStates: pick(K.physicalStates, isStringList, D.physicalStates),
		functionalStates: pick(K.functionalStates, isStringList, D.functionalStates),
		blockingFunctionalStates: pick(
			K.blockingFunctionalStates,
			(v): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string"),
			D.blockingFunctionalStates,
		),
		photosRequired: pick(K.photosRequired, isBool, D.photosRequired),
		photosMaxPerOrder: pick(K.photosMaxPerOrder, isCount, D.photosMaxPerOrder),
		maxBackdateHours: pick(K.maxBackdateHours, isPositive, D.maxBackdateHours),
		maxReworkAttempts: pick(K.maxReworkAttempts, isCount, D.maxReworkAttempts),
		cautionCountsAsPass: pick(K.cautionCountsAsPass, isBool, D.cautionCountsAsPass),
	};
}
