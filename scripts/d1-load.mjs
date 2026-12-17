// Ejecuta un archivo .sql contra una D1 en bloques, para entornos remotos (CI)
// o para la D1 local de `cf dev` (pruebas). Nunca imprime el SQL: la semilla y el
// administrador inicial llevan hashes de contraseña.
//
// Uso:
//   node scripts/d1-load.mjs --file x.sql --remote <uuid> [--from 0] [--require-empty]
//   node scripts/d1-load.mjs --file x.sql --local <url-del-explorer-local> [...]
//
// --require-empty  aborta si la base ya tiene sedes (la semilla es para una base vacía).
// --from N         continúa desde el bloque N tras un fallo (los anteriores ya se aplicaron).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
	options: {
		file: { type: "string" },
		remote: { type: "string" },
		local: { type: "string" },
		from: { type: "string", default: "0" },
		"require-empty": { type: "boolean", default: false },
		"chunk-bytes": { type: "string", default: "80000" },
	},
});

if (!args.file || (!args.remote && !args.local)) {
	console.error("Indique --file y --remote <uuid> o --local <url>.");
	process.exit(2);
}

/** Ejecuta SQL (una o varias sentencias, en un solo lote) y devuelve el resultado de D1. */
async function run(sql) {
	if (args.local) {
		const r = await fetch(`${args.local}/raw`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ sql }),
		});
		const body = await r.json();
		if (!body.success || body.result?.some((x) => !x.success)) {
			throw new Error(`D1 local rechazó el bloque: ${summarizeErrors(body)}`);
		}
		return body.result;
	}
	const out = spawnSync(
		"npx",
		["cf", "d1", "raw", args.remote, "--body", JSON.stringify({ sql })],
		{
			encoding: "utf8",
			maxBuffer: 64 * 1024 * 1024,
		},
	);
	if (out.status !== 0) {
		throw new Error(`cf d1 raw falló (código ${out.status}): ${tail(out.stderr)}`);
	}
	try {
		return JSON.parse(out.stdout);
	} catch {
		return [];
	}
}

function summarizeErrors(body) {
	const errors = body.errors ?? body.result?.filter((x) => !x.success).map((x) => x.error);
	return tail(JSON.stringify(errors ?? body));
}

/** Últimos caracteres de un error, sin valores entre comillas (podrían ser hashes). */
function tail(text) {
	return String(text ?? "")
		.replace(/'[^']{20,}'/g, "'…'")
		.slice(-400);
}

/** Primer valor de la primera fila del último resultado, tolera los formatos de D1. */
function firstValue(result) {
	const last = Array.isArray(result) ? result.at(-1) : result;
	const rows = last?.results?.rows ?? last?.results ?? [];
	const row = rows[0];
	if (Array.isArray(row)) return row[0];
	if (row && typeof row === "object") return Object.values(row)[0];
	return undefined;
}

const statements = readFileSync(args.file, "utf8")
	.split("\n")
	.filter((l) => l.trim().length > 0 && !l.trim().startsWith("--"));

const limit = Number(args["chunk-bytes"]);
const chunks = [];
let current = [];
let size = 0;
for (const line of statements) {
	if (size + line.length > limit && current.length > 0) {
		chunks.push(current.join("\n"));
		current = [];
		size = 0;
	}
	current.push(line);
	size += line.length + 1;
}
if (current.length > 0) chunks.push(current.join("\n"));

const from = Number(args.from);
if (args["require-empty"] && from === 0) {
	const sites = Number(firstValue(await run("SELECT COUNT(*) FROM sites")) ?? 0);
	if (sites > 0) {
		console.error(
			"La base ya tiene sedes: la semilla ficticia solo se carga en una base vacía. No se cambió nada.",
		);
		process.exit(3);
	}
}

console.log(`${statements.length} sentencias en ${chunks.length} bloques.`);
for (let i = from; i < chunks.length; i++) {
	try {
		await run(chunks[i]);
	} catch (error) {
		console.error(`Falló el bloque ${i} de ${chunks.length}. ${error.message}`);
		// Cada bloque es un lote atómico: si falla el primero no se aplicó nada.
		if (i === from) process.exit(1);
		console.error(`Los bloques anteriores ya quedaron aplicados. Para continuar use desde = ${i}.`);
		process.exit(4);
	}
	if (i % 10 === 0 || i === chunks.length - 1) {
		console.log(`Bloque ${i + 1}/${chunks.length} aplicado.`);
	}
}
console.log("Listo.");
