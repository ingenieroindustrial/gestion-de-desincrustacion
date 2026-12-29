/**
 * Sentencias que vacían los registros de la operación de una base de pruebas y conservan su
 * configuración (scripts/clean.ts, ADR 0050). Módulo puro para poder probarlo contra D1.
 */
export const CLEANED = "database.cleaned";

/** Tablas que se vacían, en orden de dependencias: primero las que apuntan a otras. */
export const OPERATIONAL_TABLES = [
	"round_signatures",
	"round_readings",
	"round_equipment",
	"rounds",
	"handover_certificates",
	"handovers",
	"addenda",
	"nonconformity_acceptances",
	"equipment_checks",
	"evidence_photos",
	"atp_readings",
	"issues",
	"executions",
	"requests",
	"work_orders",
	"cycles",
	"schedule_batches",
	"schedule_plans",
	"kpi_daily",
	"kpi_dirty",
	"report_notes",
	"notifications",
	"idempotency_keys",
] as const;

/** Tablas que no se tocan. `sequences` se conserva, salvo el consecutivo de las órdenes. */
export const KEPT_TABLES = [
	"roles",
	"users",
	"user_roles",
	"sessions",
	"crews",
	"crew_members",
	"sites",
	"floors",
	"units",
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
	"kpi_targets",
	"signature_policies",
	"notification_preferences",
	"saved_filters",
	"schedule_rules",
	"visit_history",
	"sequences",
	"audit_log",
] as const;

/** Una fila con el conteo de cada tabla. */
export const COUNT_SQL = `SELECT ${[...OPERATIONAL_TABLES, ...KEPT_TABLES]
	.map((t) => `(SELECT COUNT(*) FROM ${t}) AS ${t}`)
	.join(", ")}`;

/** Disparadores que impiden borrar en las tablas que se vacían: se quitan y se reponen iguales. */
export const GUARDS_SQL = `SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND sql LIKE '%BEFORE DELETE%' AND tbl_name IN (${OPERATIONAL_TABLES.map((t) => `'${t}'`).join(", ")})`;

export type Guard = { name: string; sql: string };

/** Va completa en un solo lote atómico: o se borra todo y quedan los disparadores, o no cambia nada. */
export function cleanStatements(
	guards: readonly Guard[],
	meta: { id: string; now: string; counts: Record<string, number> },
): string[] {
	const quote = (v: string) => `'${v.replaceAll("'", "''")}'`;
	return [
		...guards.map((g) => `DROP TRIGGER \`${g.name}\``),
		...OPERATIONAL_TABLES.map((t) => `DELETE FROM ${t}`),
		"DELETE FROM sequences WHERE name LIKE 'work_order:%'",
		...guards.map((g) => g.sql.trim().replace(/;$/, "")),
		`INSERT INTO audit_log (id, actor_id, action, entity, entity_id, diff_json, at) VALUES (${quote(meta.id)}, NULL, '${CLEANED}', 'database', 'staging', ${quote(JSON.stringify(meta.counts))}, ${quote(meta.now)})`,
	];
}
