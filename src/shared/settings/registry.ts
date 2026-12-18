import { z } from "zod";
import { DEFAULT_ISSUE_REASONS } from "../field/settings.ts";

/**
 * Parámetros que el Administrador edita en Configuración (§4.11). Cada cambio crea una
 * versión nueva en `settings` (solo inserción). Los valores por defecto son ejemplos
 * configurables, no reglas clínicas.
 */

export type SettingKind =
	| { type: "boolean" }
	| { type: "integer"; min: number; max: number; unit: string }
	| { type: "percent"; min: number; max: number }
	| { type: "time" }
	| { type: "list"; minItems: number; maxItems: number }
	| { type: "reasons" };

export type SettingGroup = "atp" | "field" | "handover" | "dashboard" | "scheduling" | "auth";

export interface SettingDef {
	key: string;
	group: SettingGroup;
	label: string;
	help: string;
	kind: SettingKind;
	defaultValue: SettingValue;
}

export type SettingValue = boolean | number | string | string[] | { code: string; label: string }[];

export const SETTING_GROUPS: ReadonlyArray<{ key: SettingGroup; label: string }> = [
	{ key: "atp", label: "Luminometría y reprocesos" },
	{ key: "field", label: "Registro en campo" },
	{ key: "handover", label: "Entrega y firma" },
	{ key: "dashboard", label: "Tablero, alertas y resumen diario" },
	{ key: "scheduling", label: "Programación" },
	{ key: "auth", label: "Ingreso y sesiones" },
];

export const SETTINGS: ReadonlyArray<SettingDef> = [
	{
		key: "rework.max_attempts",
		group: "atp",
		label: "Reprocesos permitidos",
		help: "Relimpiezas antes de escalar la orden a Coordinación.",
		kind: { type: "integer", min: 0, max: 10, unit: "reprocesos" },
		defaultValue: 2,
	},
	{
		key: "atp.caution_counts_as_pass",
		group: "atp",
		label: "La banda de precaución cuenta como conforme",
		help: "Si se apaga, una lectura en precaución exige relimpieza.",
		kind: { type: "boolean" },
		defaultValue: true,
	},
	{
		key: "kpi.hotspot_min_readings",
		group: "atp",
		label: "Lecturas mínimas para un punto caliente",
		help: "Un punto entra al top de puntos calientes solo con este número de lecturas en el periodo.",
		kind: { type: "integer", min: 1, max: 1000, unit: "lecturas" },
		defaultValue: 20,
	},
	{
		key: "issues.reasons",
		group: "field",
		label: "Motivos de novedad",
		help: "Opciones que ve Biomédica al registrar que una orden no se pudo ejecutar.",
		kind: { type: "reasons" },
		defaultValue: DEFAULT_ISSUE_REASONS,
	},
	{
		key: "equipment.physical_states",
		group: "field",
		label: "Estados físicos del equipo",
		help: "Opciones del estado físico de cada equipo.",
		kind: { type: "list", minItems: 1, maxItems: 12 },
		defaultValue: ["Bueno", "Regular", "Malo"],
	},
	{
		key: "equipment.functional_states",
		group: "field",
		label: "Estados funcionales del equipo",
		help: "Opciones del estado funcional de cada equipo.",
		kind: { type: "list", minItems: 1, maxItems: 12 },
		defaultValue: ["Funciona", "No funciona"],
	},
	{
		key: "equipment.blocking_functional_states",
		group: "field",
		label: "Estados que dejan el equipo no apto",
		help: "Deben ser estados funcionales de la lista anterior.",
		kind: { type: "list", minItems: 0, maxItems: 12 },
		defaultValue: ["No funciona"],
	},
	{
		key: "photos.required",
		group: "field",
		label: "Fotos obligatorias",
		help: "Exige foto del antes y del después en cada orden.",
		kind: { type: "boolean" },
		defaultValue: false,
	},
	{
		key: "photos.max_per_order",
		group: "field",
		label: "Fotos por orden",
		help: "Máximo de fotos por orden (cada una ocupa unos 100 KB en R2).",
		kind: { type: "integer", min: 0, max: 20, unit: "fotos" },
		defaultValue: 4,
	},
	{
		key: "records.max_backdate_hours",
		group: "field",
		label: "Registro tardío permitido",
		help: "Horas hacia atrás que acepta un registro hecho sin señal; más allá pide justificación.",
		kind: { type: "integer", min: 1, max: 168, unit: "horas" },
		defaultValue: 12,
	},
	{
		key: "handover.rejection_counts_as_rework",
		group: "handover",
		label: "El rechazo de la entrega gasta un reproceso",
		help: "Si se enciende, cada rechazo cuenta contra los reprocesos permitidos.",
		kind: { type: "boolean" },
		defaultValue: false,
	},
	{
		key: "handover.pin_max_failures",
		group: "handover",
		label: "Intentos de PIN antes del bloqueo",
		help: "Intentos fallidos seguidos que bloquean el PIN del receptor.",
		kind: { type: "integer", min: 3, max: 10, unit: "intentos" },
		defaultValue: 5,
	},
	{
		key: "handover.pin_lockout_minutes",
		group: "handover",
		label: "Bloqueo del PIN",
		help: "Minutos que dura el bloqueo del PIN.",
		kind: { type: "integer", min: 1, max: 1440, unit: "minutos" },
		defaultValue: 15,
	},
	{
		key: "alerts.signature_pending_hours",
		group: "dashboard",
		label: "Firma pendiente después de",
		help: "Horas en «Pendiente de entrega» para contar la orden como firma pendiente y avisar.",
		kind: { type: "integer", min: 1, max: 720, unit: "horas" },
		defaultValue: 24,
	},
	{
		key: "alerts.unfit_open_hours",
		group: "dashboard",
		label: "Equipo no apto abierto después de",
		help: "Horas en «No apto» para resaltar la orden en el tablero y avisar a Coordinación.",
		kind: { type: "integer", min: 1, max: 720, unit: "horas" },
		defaultValue: 24,
	},
	{
		key: "alerts.due_soon_hours",
		group: "dashboard",
		label: "Aviso de orden por vencer",
		help: "Horas antes del fin de la ventana para avisar que una orden está por vencer.",
		kind: { type: "integer", min: 1, max: 168, unit: "horas" },
		defaultValue: 24,
	},
	{
		key: "alerts.supplies_expiring_days",
		group: "dashboard",
		label: "Aviso de luminómetro o lote por vencer",
		help: "Días antes de la verificación del luminómetro o del vencimiento del lote de hisopos.",
		kind: { type: "integer", min: 1, max: 120, unit: "días" },
		defaultValue: 15,
	},
	{
		key: "notifications.daily_summary_time",
		group: "dashboard",
		label: "Hora del resumen diario",
		help: "Hora de Colombia en que Coordinación recibe el resumen diario en la app.",
		kind: { type: "time" },
		defaultValue: "06:30",
	},
	{
		key: "scheduling.max_batch_write_share",
		group: "scheduling",
		label: "Tope de escrituras de un plan masivo",
		help: "Parte de las 100.000 filas diarias de D1 que puede usar un plan masivo en un día (ADR 0019).",
		kind: { type: "percent", min: 10, max: 90 },
		defaultValue: 0.5,
	},
	{
		key: "auth.session_hours",
		group: "auth",
		label: "Duración máxima de la sesión",
		help: "Horas desde el ingreso hasta pedir la contraseña de nuevo.",
		kind: { type: "integer", min: 1, max: 72, unit: "horas" },
		defaultValue: 12,
	},
	{
		key: "auth.idle_minutes",
		group: "auth",
		label: "Cierre por inactividad",
		help: "Minutos sin uso que cierran la sesión.",
		kind: { type: "integer", min: 5, max: 720, unit: "minutos" },
		defaultValue: 120,
	},
	{
		key: "auth.max_failed_logins",
		group: "auth",
		label: "Intentos de ingreso antes del bloqueo",
		help: "Contraseñas erradas seguidas que bloquean el usuario.",
		kind: { type: "integer", min: 3, max: 20, unit: "intentos" },
		defaultValue: 5,
	},
	{
		key: "auth.lockout_minutes",
		group: "auth",
		label: "Bloqueo del usuario",
		help: "Minutos que dura el bloqueo por intentos fallidos.",
		kind: { type: "integer", min: 1, max: 1440, unit: "minutos" },
		defaultValue: 15,
	},
	{
		key: "auth.password_min_length",
		group: "auth",
		label: "Largo mínimo de la contraseña",
		help: "Caracteres mínimos de una contraseña nueva.",
		kind: { type: "integer", min: 8, max: 64, unit: "caracteres" },
		defaultValue: 10,
	},
	{
		key: "auth.force_password_change",
		group: "auth",
		label: "Cambiar la contraseña en el primer ingreso",
		help: "Obliga a cambiar la contraseña que asignó el Administrador.",
		kind: { type: "boolean" },
		defaultValue: true,
	},
];

export const SETTINGS_BY_KEY: ReadonlyMap<string, SettingDef> = new Map(
	SETTINGS.map((d) => [d.key, d]),
);

const itemText = z
	.string()
	.trim()
	.min(1, "Escriba un valor.")
	.max(60, "Cada opción admite hasta 60 caracteres.");

/** Validación del valor de un parámetro según su tipo. */
export function settingValueSchema(def: SettingDef): z.ZodType<SettingValue> {
	const k = def.kind;
	switch (k.type) {
		case "boolean":
			return z.boolean({ message: "Elija sí o no." });
		case "integer":
			return z
				.number({ message: "Escriba un número." })
				.int("Debe ser un número entero.")
				.min(k.min, `El mínimo es ${k.min}.`)
				.max(k.max, `El máximo es ${k.max}.`);
		case "percent":
			return z
				.number({ message: "Escriba un porcentaje." })
				.min(k.min / 100, `El mínimo es ${k.min} %.`)
				.max(k.max / 100, `El máximo es ${k.max} %.`);
		case "time":
			return z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use el formato HH:MM de 24 horas.");
		case "list":
			return z
				.array(itemText)
				.min(k.minItems, `Agregue al menos ${k.minItems} opción.`)
				.max(k.maxItems, `Máximo ${k.maxItems} opciones.`)
				.refine(
					(items) => new Set(items.map((i) => i.toLowerCase())).size === items.length,
					"Hay opciones repetidas.",
				);
		case "reasons":
			return z
				.array(
					z.object({
						code: z
							.string()
							.regex(/^[a-z][a-z0-9_]{1,39}$/, "El código usa minúsculas, números y guion bajo."),
						label: itemText,
					}),
				)
				.min(1, "Agregue al menos un motivo.")
				.max(20, "Máximo 20 motivos.")
				.refine(
					(items) => new Set(items.map((i) => i.code)).size === items.length,
					"Hay códigos repetidos.",
				);
	}
}

/** Reglas entre parámetros: los estados que bloquean deben existir entre los funcionales. */
export function crossCheck(
	key: string,
	value: SettingValue,
	current: (key: string) => SettingValue | undefined,
): string | null {
	if (key === "equipment.blocking_functional_states") {
		const functional = (current("equipment.functional_states") as string[] | undefined) ?? [];
		const missing = (value as string[]).filter((v) => !functional.includes(v));
		if (missing.length > 0) return `No están entre los estados funcionales: ${missing.join(", ")}.`;
	}
	if (key === "equipment.functional_states") {
		const blocking =
			(current("equipment.blocking_functional_states") as string[] | undefined) ?? [];
		const missing = blocking.filter((v) => !(value as string[]).includes(v));
		if (missing.length > 0)
			return `Primero quite de los estados que dejan el equipo no apto: ${missing.join(", ")}.`;
	}
	return null;
}

export const updateSettingSchema = z.object({
	value: z.unknown(),
	expectedVersion: z.number().int().min(0),
});

/** Meta de un indicador (§4.7): fracción de 0 a 1 guardada en milésimas. */
export const kpiTargetSchema = z.object({
	kpiKey: z.string().min(1),
	target: z.number().min(0, "La meta va de 0 % a 100 %.").max(1, "La meta va de 0 % a 100 %."),
});

/** Bandas RLU de un modelo y categoría (§4.4). */
export const thresholdSetSchema = z
	.object({
		luminometerModel: z.string().trim().min(2, "Escriba el modelo.").max(80),
		surfaceCategory: z.enum(["near_patient", "high_touch", "environmental"]),
		passMax: z.number().int().min(0, "No puede ser negativo.").max(999_999),
		cautionMax: z.number().int().max(999_999).nullable(),
	})
	.refine((v) => v.cautionMax === null || v.cautionMax > v.passMax, {
		message: "El límite de precaución debe ser mayor que el de conforme.",
		path: ["cautionMax"],
	});
