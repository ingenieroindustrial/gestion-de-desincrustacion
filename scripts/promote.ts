/// <reference types="node" />
/**
 * Prepara el SQL que pasa la configuración de staging a producción en la primera salida
 * (ADR 0043). Solo lee staging. No escribe el archivo si producción ya se cargó o ya tiene
 * órdenes. Nunca imprime datos: el repositorio y sus registros son públicos.
 *
 * Uso: node --experimental-strip-types scripts/promote.ts --from <uuid> --to <uuid> --sql salida.sql
 */
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
	PROMOTED,
	PROMOTED_TABLES,
	type PromotedTable,
	promoteStatements,
	type Row,
} from "../db/seed/promote-sql.ts";
import { uuidv7 } from "../src/shared/ids.ts";

const { values: args } = parseArgs({
	options: { from: { type: "string" }, to: { type: "string" }, sql: { type: "string" } },
});
if (!args.from || !args.to || !args.sql || args.from === args.to) {
	console.error("Indica --from, --to (distintas) y --sql.");
	process.exit(2);
}

/** Filas de una consulta. Ante un error no muestra la respuesta, que podría traer datos. */
function select(database: string, sql: string, label: string): Row[] {
	const run = spawnSync("npx", ["cf", "d1", "raw", database, "--body", JSON.stringify({ sql })], {
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	});
	try {
		if (run.status !== 0) throw new Error();
		const parsed = JSON.parse(run.stdout);
		const [first] = Array.isArray(parsed) ? parsed : parsed.result;
		const { columns, rows } = first.results as { columns: string[]; rows: Row[string][][] };
		if (!Array.isArray(columns) || !Array.isArray(rows)) throw new Error();
		return rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? null])));
	} catch {
		console.error(`No se pudo leer ${label} (código ${run.status}).`);
		process.exit(1);
	}
}

const [state] = select(
	args.to,
	`SELECT (SELECT COUNT(*) FROM audit_log WHERE action = '${PROMOTED}') AS done, (SELECT COUNT(*) FROM work_orders) AS orders`,
	"el estado de producción",
);
if (Number(state?.done) > 0 || Number(state?.orders) > 0) {
	console.log("Producción ya tiene sus datos: no se copia nada.");
	process.exit(0);
}

const data: Partial<Record<PromotedTable, Row[]>> = {};
for (const table of PROMOTED_TABLES)
	data[table] = select(args.from, `SELECT * FROM ${table}`, table);
if (!data.sites?.length || !data.users?.length) {
	console.error("Staging no tiene sedes o usuarios: no hay qué pasar a producción.");
	process.exit(1);
}
const statements = promoteStatements(data, { id: uuidv7(), now: new Date().toISOString() });
writeFileSync(args.sql, `${statements.join("\n")}\n`, { mode: 0o600 });
console.log(PROMOTED_TABLES.map((t) => `${t}: ${data[t]?.length ?? 0}`).join("\n"));
