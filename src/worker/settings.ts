import { desc, eq, like } from "drizzle-orm";
import { settings } from "../../db/schema/index.ts";
import type { Database } from "./env.ts";

/**
 * Valores por defecto si la clave no existe en `settings`. Son ejemplos
 * configurables, no reglas clínicas ni de la clínica (ADR 0015).
 */
export const AUTH_DEFAULTS = {
	"auth.session_hours": 12,
	"auth.idle_minutes": 120,
	"auth.max_failed_logins": 5,
	"auth.lockout_minutes": 15,
	"auth.password_min_length": 10,
	"auth.force_password_change": true,
} as const;

export type AuthSettingKey = keyof typeof AUTH_DEFAULTS;
type Widen<T> = T extends number ? number : T extends boolean ? boolean : T;

/** Lee la versión vigente (la más alta) de una clave de configuración. */
export async function getSetting<K extends AuthSettingKey>(
	db: Database,
	key: K,
): Promise<Widen<(typeof AUTH_DEFAULTS)[K]>> {
	const row = await db
		.select({ valueJson: settings.valueJson })
		.from(settings)
		.where(eq(settings.key, key))
		.orderBy(desc(settings.version))
		.limit(1)
		.get();
	const fallback = AUTH_DEFAULTS[key] as Widen<(typeof AUTH_DEFAULTS)[K]>;
	if (!row) return fallback;
	const parsed = JSON.parse(row.valueJson) as { value?: unknown };
	return typeof parsed.value === typeof fallback ? (parsed.value as typeof fallback) : fallback;
}

/** Lee toda la configuración de ingreso en una sola consulta. */
export async function getAuthSettings(db: Database) {
	const rows = await db
		.select({ key: settings.key, valueJson: settings.valueJson, version: settings.version })
		.from(settings)
		.where(like(settings.key, "auth.%"))
		.all();
	const latest = new Map<string, { version: number; valueJson: string }>();
	for (const row of rows) {
		const current = latest.get(row.key);
		if (!current || row.version > current.version) latest.set(row.key, row);
	}
	const result: Record<string, unknown> = {};
	for (const [key, fallback] of Object.entries(AUTH_DEFAULTS)) {
		const row = latest.get(key);
		const value = row ? (JSON.parse(row.valueJson) as { value?: unknown }).value : undefined;
		result[key] = typeof value === typeof fallback ? value : fallback;
	}
	return result as { [K in AuthSettingKey]: Widen<(typeof AUTH_DEFAULTS)[K]> };
}
