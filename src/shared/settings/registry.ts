import { z } from "zod";
import { DEFAULT_CYCLE_DAYS, DEFAULT_DAILY_GOAL } from "../scheduling/cycle.ts";

/**
 * Parámetros que el Administrador edita en Configuración (§4.11). Cada cambio crea una
 * versión nueva en `settings` (solo inserción). Los valores por defecto son ejemplos
 * configurables, no reglas clínicas.
 */

export type SettingKind =
	| { type: "boolean" }
	| { type: "integer"; min: number; max: number; unit: string }
	/** Entero que puede quedar sin definir (`null`). */
	| { type: "optional_integer"; min: number; max: number; unit: string }
	| { type: "percent"; min: number; max: number }
	| { type: "time" };

export type SettingGroup = "round" | "dashboard" | "scheduling" | "auth";

export interface SettingDef {
	key: string;
	group: SettingGroup;
	label: string;
	help: string;
	kind: SettingKind;
	defaultValue: SettingValue;
}

export type SettingValue = boolean | number | string | null;

export const SETTING_GROUPS: ReadonlyArray<{ key: SettingGroup; label: string }> = [
	{ key: "round", label: "Ronda y luminometría" },
	{ key: "dashboard", label: "Dashboard, alertas y resumen diario" },
	{ key: "scheduling", label: "Programación" },
	{ key: "auth", label: "Ingreso y sesiones" },
];

export const SETTINGS: ReadonlyArray<SettingDef> = [
	{
		key: "round.rlu_limit",
		group: "round",
		label: "Límite de luminometría",
		help: "Valor máximo en RLU para que una superficie cumpla. La ronda sugiere «Cumple» o «No cumple» con este límite. Vacío: quien mide lo marca a mano. Lo define el Comité de Infecciones.",
		kind: { type: "optional_integer", min: 1, max: 999_999, unit: "RLU" },
		defaultValue: null,
	},
	{
		key: "kpi.hotspot_min_readings",
		group: "round",
		label: "Mediciones mínimas para una superficie crítica",
		help: "Una superficie entra al listado de las que más fallan solo con este número de mediciones en el periodo.",
		kind: { type: "integer", min: 1, max: 1000, unit: "mediciones" },
		defaultValue: 20,
	},
	{
		key: "alerts.signature_pending_hours",
		group: "dashboard",
		label: "Aviso de ronda sin firmar",
		help: "Horas desde que la orden se marcó como realizada para avisar que la ronda sigue sin firmas.",
		kind: { type: "integer", min: 1, max: 720, unit: "horas" },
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
		help: "Hora de Colombia en que el Líder y Biomédica reciben el resumen diario en la app.",
		kind: { type: "time" },
		defaultValue: "06:30",
	},
	{
		key: "scheduling.daily_goal",
		group: "scheduling",
		label: "Meta diaria",
		help: "Desincrustaciones que el equipo quiere realizar cada día hábil. Se muestra en Programación, Seguimiento y Dashboard; no bloquea nada.",
		kind: { type: "integer", min: 1, max: 100, unit: "áreas" },
		defaultValue: DEFAULT_DAILY_GOAL,
	},
	{
		key: "scheduling.cycle_days",
		group: "scheduling",
		label: "Duración del ciclo",
		help: "Días de calendario que se proponen al abrir un ciclo. La fecha de cierre se puede cambiar.",
		kind: { type: "integer", min: 7, max: 180, unit: "días" },
		defaultValue: DEFAULT_CYCLE_DAYS,
	},
	{
		key: "scheduling.max_batch_write_share",
		group: "scheduling",
		label: "Tope de escrituras de un lote",
		help: "Parte de las 100.000 filas diarias de D1 que puede usar un lote de programación en un día (ADR 0019).",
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

/** Validación del valor de un parámetro según su tipo. */
export function settingValueSchema(def: SettingDef): z.ZodType<SettingValue> {
	const k = def.kind;
	switch (k.type) {
		case "boolean":
			return z.boolean({ message: "Elige sí o no." });
		case "integer":
			return z
				.number({ message: "Escribe un número." })
				.int("Debe ser un número entero.")
				.min(k.min, `El mínimo es ${k.min}.`)
				.max(k.max, `El máximo es ${k.max}.`);
		case "optional_integer":
			return z
				.number({ message: "Escribe un número o deja el campo vacío." })
				.int("Debe ser un número entero.")
				.min(k.min, `El mínimo es ${k.min}.`)
				.max(k.max, `El máximo es ${k.max}.`)
				.nullable();
		case "percent":
			return z
				.number({ message: "Escribe un porcentaje." })
				.min(k.min / 100, `El mínimo es ${k.min} %.`)
				.max(k.max / 100, `El máximo es ${k.max} %.`);
		case "time":
			return z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Usa el formato HH:MM de 24 horas.");
	}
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
