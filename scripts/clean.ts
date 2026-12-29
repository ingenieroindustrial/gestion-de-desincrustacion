/// <reference types="node" />
/**
 * Cuenta o vacía los registros de la operación de staging (ADR 0050). Solo imprime conteos:
 * el repositorio y sus registros son públicos. El respaldo lo hace antes scripts/ci-d1-clean.sh.
 *
 * Uso: node --experimental-strip-types scripts/clean.ts --database <uuid> [--apply]
 */
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import {
	COUNT_SQL,
	cleanStatements,
	GUARDS_SQL,
	KEPT_TABLES,
	OPERATIONAL_TABLES,
} from "../db/seed/clean-sql.ts";
import { uuidv7 } from "../src/shared/ids.ts";

const { values: args } = parseArgs({
	options: { database: { type: "string" }, apply: { type: "boolean", default: false } },
});
if (!args.database) {
	console.error("Indica --database.");
	process.exit(2);
}
const database = args.database;

type Row = Record<string, string | number | null>;

/** Ejecuta un lote. Ante un error no muestra la respuesta, que podría traer datos. */
function run(sql: string, label: string): Row[] {
	const out = spawnSync("npx", ["cf", "d1", "raw", database, "--body", JSON.stringify({ sql })], {
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	});
	try {
		if (out.status !== 0) throw new Error();
		const parsed = JSON.parse(out.stdout);
		const [first] = Array.isArray(parsed) ? parsed : parsed.result;
		const { columns = [], rows = [] } = first?.results ?? {};
		return (rows as Row[string][][]).map((r) =>
			Object.fromEntries((columns as string[]).map((c, i) => [c, r[i] ?? null])),
		);
	} catch {
		console.error(`Falló: ${label} (código ${out.status}).`);
		process.exit(1);
	}
}

function count(): Record<string, number> {
	const [row] = run(COUNT_SQL, "contar los registros");
	if (!row) {
		console.error("El conteo llegó vacío.");
		process.exit(1);
	}
	return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]));
}
const show = (title: string, tables: readonly string[], counts: Record<string, number>) =>
	console.log(`\n${title}\n${tables.map((t) => `${t}: ${counts[t]}`).join("\n")}`);

const before = count();
show("SE BORRA", OPERATIONAL_TABLES, before);
show("SE CONSERVA", KEPT_TABLES, before);
if (!args.apply) process.exit(0);

const guards = run(GUARDS_SQL, "leer los disparadores").map((r) => ({
	name: String(r.name),
	sql: String(r.sql),
}));
const counts = Object.fromEntries(OPERATIONAL_TABLES.map((t) => [t, before[t] ?? 0]));
const statements = cleanStatements(guards, { id: uuidv7(), now: new Date().toISOString(), counts });
run(`${statements.join(";\n")};`, "vaciar los registros");

const after = count();
show("DESPUÉS: OPERACIÓN", OPERATIONAL_TABLES, after);
show("DESPUÉS: CONFIGURACIÓN", KEPT_TABLES, after);
const restored = run(GUARDS_SQL, "comprobar los disparadores").length;
console.log(`\nDisparadores repuestos: ${restored} de ${guards.length}.`);
const left = OPERATIONAL_TABLES.filter((t) => after[t] !== 0);
if (left.length > 0 || restored !== guards.length) {
	console.error(`Revisa: quedaron filas en ${left.join(", ") || "ninguna tabla"}.`);
	process.exit(1);
}
