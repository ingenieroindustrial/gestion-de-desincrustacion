import {
	FIELD_SETTING_KEYS,
	type FieldSettings,
	readFieldSettings,
} from "../shared/field/settings.ts";

const KEYS = Object.values(FIELD_SETTING_KEYS);

/** Configuración de campo vigente en una sola consulta (ADR 0022). */
export async function loadFieldSettings(db: D1Database): Promise<FieldSettings> {
	const { results } = await db
		.prepare(
			`SELECT key, value_json AS valueJson, version FROM settings WHERE key IN (${KEYS.map(() => "?").join(",")})`,
		)
		.bind(...KEYS)
		.all<{ key: string; valueJson: string; version: number }>();
	return readFieldSettings(results);
}
