// E2E (§13): siembra una D1 local nueva, levanta `cf dev` en su propio grupo de procesos,
// corre Playwright y apaga el servidor al final, pase lo que pase.
// Uso: npm run e2e [-- argumentos de playwright]
import { spawn, spawnSync } from "node:child_process";

const PORT = 8790;
const run = (cmd, args, env = process.env) => {
	const r = spawnSync(cmd, args, { stdio: "inherit", env });
	if (r.status !== 0) process.exit(r.status ?? 1);
};

run("npm", ["run", "db:seed:generate", "--silent"]);
run("npm", ["run", "db:reset", "--silent"]);

// Browser Run local lanza Chrome con --no-sandbox solo si CI está definido.
const dev = spawn("npx", ["cf", "dev", "--port", String(PORT)], {
	stdio: ["ignore", "pipe", "pipe"],
	detached: true,
	env: { ...process.env, CI: "1" },
});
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
for (const signal of ["SIGINT", "SIGTERM"])
	process.on(signal, () => {
		stop();
		process.exit(130);
	});

let ready = false;
for (let i = 0; i < 120 && !ready; i++) {
	try {
		ready = (await fetch(`http://localhost:${PORT}/api/v1/health`)).ok;
	} catch {}
	if (!ready) await new Promise((r) => setTimeout(r, 1000));
}
if (!ready) {
	console.error(devLog);
	console.error("cf dev no respondió a tiempo.");
	process.exit(1);
}

const tests = spawnSync("npx", ["playwright", "test", ...process.argv.slice(2)], {
	stdio: "inherit",
	env: { ...process.env, E2E_BASE_URL: `http://localhost:${PORT}` },
});
process.exit(tests.status ?? 1);
