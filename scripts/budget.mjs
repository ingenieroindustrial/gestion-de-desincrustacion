// Presupuesto de rendimiento (§10, Fase 5): el JS inicial que descarga cualquier ruta
// cargada sin división (ingreso y campo) debe pesar menos de 200 KB con gzip.
// Recorre desde index.html las importaciones estáticas del build; las rutas perezosas
// (tablero, programación, catálogo) no cuentan porque se descargan al abrirlas.
// Uso: npm run build && node scripts/budget.mjs
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = ".cloudflare/output/v1/workers/default/assets";
const LIMIT_KB = Number(process.env.BUDGET_INITIAL_JS_KB ?? 200);
const CSS_LIMIT_KB = Number(process.env.BUDGET_INITIAL_CSS_KB ?? 30);

if (!existsSync(join(ROOT, "index.html"))) {
	console.error("No hay build. Ejecuta primero npm run build.");
	process.exit(1);
}
const html = readFileSync(join(ROOT, "index.html"), "utf8");
const refs = (re) => [...html.matchAll(re)].map((m) => m[1]);
const pending = [
	...refs(/<script[^>]+src="([^"]+\.js)"/g),
	...refs(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g),
];
const seen = new Set();
let js = 0;
const rows = [];
while (pending.length) {
	const url = pending.pop();
	if (seen.has(url)) continue;
	seen.add(url);
	const code = readFileSync(join(ROOT, url));
	const size = gzipSync(code, { level: 9 }).length;
	js += size;
	rows.push([url, size]);
	// Solo importaciones estáticas: `import … from "./x.js"` e `import "./x.js"`.
	const dir = url.slice(0, url.lastIndexOf("/") + 1);
	for (const m of code
		.toString()
		.matchAll(/(?:^|[;\n}])\s*import\s*(?:[^"'()]*?from\s*)?["'](\.\/[^"']+\.js)["']/g))
		pending.push(dir + m[1].slice(2));
}
let css = 0;
for (const url of refs(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+\.css)"/g))
	css += gzipSync(readFileSync(join(ROOT, url)), { level: 9 }).length;

const kb = (n) => (n / 1024).toFixed(1);
rows.sort((a, b) => b[1] - a[1]);
for (const [url, size] of rows.slice(0, 8)) console.log(`${kb(size).padStart(7)} KB  ${url}`);
console.log(`JS inicial: ${kb(js)} KB gzip en ${rows.length} archivos (límite ${LIMIT_KB} KB).`);
console.log(`CSS inicial: ${kb(css)} KB gzip (límite ${CSS_LIMIT_KB} KB).`);
const over = [];
if (js > LIMIT_KB * 1024) over.push("JS");
if (css > CSS_LIMIT_KB * 1024) over.push("CSS");
if (over.length) {
	console.error(
		`Se superó el presupuesto de ${over.join(" y ")}. Revisa qué entró al bundle inicial.`,
	);
	process.exit(1);
}
