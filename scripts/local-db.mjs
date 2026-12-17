// Aplica migraciones y semilla a la D1 local de `cf dev`.
// `cf d1 migrations apply --local` exige un UUID y la base local se identifica
// por nombre, así que usamos el Local Explorer de `cf dev` (API local de D1).
// Uso: node scripts/local-db.mjs migrate | seed | reset
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const PORT = 8799;
// `localhost`: en la CI Vite escucha solo en ::1.
const BASE = `http://localhost:${PORT}/cdn-cgi/local/explorer/api/d1/database`;
const DB_ID = "DB-gestion-desincrustacion-dev";
const MIGRATIONS_DIR = "db/migrations";
const SEED_FILE = "db/seed/out/seed.sql";
const command = process.argv[2] ?? "migrate";

if (command === "reset") {
	rmSync(".cloudflare/state/v3/d1", { recursive: true, force: true });
	console.log("D1 local eliminada.");
}

const dev = spawn("npx", ["cf", "dev", "--port", String(PORT)], {
	stdio: ["ignore", "pipe", "pipe"],
	detached: true,
});
// Se guarda la salida de `cf dev` para mostrarla solo si no arranca.
let devLog = "";
const keep = (chunk) => {
	devLog = (devLog + chunk.toString()).slice(-8000);
};
dev.stdout.on("data", keep);
dev.stderr.on("data", keep);
const stop = () => {
	try {
		if (dev.pid) process.kill(-dev.pid, "SIGTERM");
	} catch {}
};
process.on("exit", stop);

async function waitForDev() {
	// La primera vez en la CI, `cf dev` tarda en preparar Vite y workerd.
	for (let i = 0; i < 240; i++) {
		try {
			const r = await fetch(BASE);
			if (r.ok) return;
		} catch {}
		await new Promise((r) => setTimeout(r, 500));
	}
	console.error(devLog);
	throw new Error("cf dev no respondió a tiempo.");
}

async function raw(sql) {
	const r = await fetch(`${BASE}/${DB_ID}/raw`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ sql }),
	});
	const body = await r.json();
	if (!body.success || body.result?.some((x) => !x.success)) {
		throw new Error(`Error de D1: ${JSON.stringify(body.errors ?? body.result).slice(0, 500)}`);
	}
	return body.result;
}

const rows = (result) => result.at(-1)?.results?.rows ?? [];

async function migrate() {
	await raw(
		"CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
	);
	const applied = new Set(rows(await raw("SELECT name FROM d1_migrations")).map((r) => r[0]));
	const files = readdirSync(MIGRATIONS_DIR)
		.filter((f) => f.endsWith(".sql"))
		.sort();
	for (const file of files) {
		if (applied.has(file)) continue;
		const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8").replaceAll(
			"--> statement-breakpoint",
			"",
		);
		await raw(`${sql}\nINSERT INTO d1_migrations (name) VALUES ('${file}');`);
		console.log(`Migración aplicada: ${file}`);
	}
}

async function seed() {
	if (!existsSync(SEED_FILE))
		throw new Error(`No existe ${SEED_FILE}. Ejecute primero: npm run db:seed:generate`);
	const lines = readFileSync(SEED_FILE, "utf8")
		.split("\n")
		.filter((l) => l.trim().length > 0);
	// D1 limita el tamaño de cada envío: agrupamos hasta ~90 KB.
	let chunk = [];
	let size = 0;
	for (const line of lines) {
		if (size + line.length > 90_000 && chunk.length > 0) {
			await raw(chunk.join("\n"));
			chunk = [];
			size = 0;
		}
		chunk.push(line);
		size += line.length + 1;
	}
	if (chunk.length > 0) await raw(chunk.join("\n"));
	console.log(`Semilla aplicada: ${lines.length} sentencias.`);
}

try {
	await waitForDev();
	await migrate();
	if (command === "seed" || command === "reset") await seed();
} finally {
	stop();
}
process.exit(0);
