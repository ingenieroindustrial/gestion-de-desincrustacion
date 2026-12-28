/**
 * Sentencias que pasan la configuración de staging a una base de producción nueva
 * (scripts/promote.ts, ADR 0043). Módulo puro para poder probarlo contra D1.
 */
export type Row = Record<string, string | number | null>;

export const PROMOTED = "database.promoted";

/**
 * Tablas que se copian, en orden de dependencias. Quedan por fuera a propósito las órdenes,
 * rondas, firmas, lotes, indicadores, avisos, sesiones y la bitácora: en staging son pruebas.
 */
export const PROMOTED_TABLES = [
	"roles",
	"users",
	"sites",
	"floors",
	"units",
	"user_roles",
	"checkpoint_templates",
	"checkpoint_template_versions",
	"checkpoints",
	"protocols",
	"protocol_versions",
	"asset_types",
	"equipment_groups",
	"signers",
	"assets",
	"frequency_rules",
	"threshold_sets",
	"luminometers",
	"swab_lots",
	"products",
	"holidays",
	"settings",
	"visit_history",
	"schedule_rules",
] as const;
export type PromotedTable = (typeof PROMOTED_TABLES)[number];

/** Columnas que no se conservan: intentos de ingreso y fotos que viven en el R2 de staging. */
const RESET: Partial<Record<PromotedTable, Row>> = {
	users: { failed_logins: 0, locked_until: null, last_login_at: null },
	checkpoints: { reference_photo_key: null },
};

function literal(value: string | number | null | undefined): string {
	if (value === null || value === undefined) return "NULL";
	if (typeof value === "number") return String(value);
	// Una sentencia por línea: así la parte en bloques scripts/d1-load.mjs.
	return `'${value.replaceAll("'", "''").replaceAll("\r", "").replaceAll("\n", "'||char(10)||'")}'`;
}

/** Repetirla no duplica nada: cada fila conserva su id y lo que ya existe no se toca. */
export function promoteStatements(
	data: Partial<Record<PromotedTable, readonly Row[]>>,
	meta: { id: string; now: string },
): string[] {
	const out: string[] = [];
	const counts: Record<string, number> = {};
	for (const table of PROMOTED_TABLES) {
		const rows = [...(data[table] ?? [])];
		// Las habitaciones van antes que los equipos que están dentro de ellas.
		if (table === "assets")
			rows.sort((a, b) => Number(a.room_id !== null) - Number(b.room_id !== null));
		counts[table] = rows.length;
		for (const source of rows) {
			const row = { ...source, ...RESET[table] };
			const columns = Object.keys(row);
			out.push(
				`INSERT OR IGNORE INTO ${table} (${columns.join(", ")}) VALUES (${columns.map((c) => literal(row[c])).join(", ")});`,
			);
		}
	}
	// La marca va de última: si la carga se corta, se puede repetir completa.
	out.push(
		`INSERT INTO audit_log (id, actor_id, action, entity, entity_id, diff_json, at) VALUES (${literal(meta.id)}, NULL, '${PROMOTED}', 'database', 'production', ${literal(JSON.stringify(counts))}, ${literal(meta.now)});`,
	);
	return out;
}
