import { existsSync, readFileSync } from "node:fs";

/** Página que dejó `cf deploy` en esta máquina; no existe en el job de humo de los PR. */
const BUILT_INDEX = ".cloudflare/output/v1/workers/default/assets/index.html";
const LIMIT_MS = 180_000;
const PAUSE_MS = 3_000;
/** Rondas seguidas sin fallos: unos servidores de Cloudflare reciben la versión antes que otros. */
const ROUNDS = 6;

const assetsOf = (html: string) =>
	[
		...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1] ?? "")),
	].sort();

/** Devuelve lo que falta para que la versión esté completa, o `null` si ya lo está. */
async function pending(base: string, expected: string[] | null): Promise<string | null> {
	const get = (path: string) =>
		fetch(new URL(path, base), { cache: "no-store", signal: AbortSignal.timeout(10_000) });
	try {
		const page = await get("/ingresar");
		const assets = assetsOf(await page.text());
		if (!page.ok || assets.length === 0) return `/ingresar respondió ${page.status} sin archivos`;
		if (expected && assets.join() !== expected.join())
			return "todavía responde la versión anterior";
		for (const path of assets) {
			const file = await get(path);
			await file.arrayBuffer();
			// Un archivo que aún no llega se responde con la página de inicio (HTML, 200).
			const type = file.headers.get("content-type") ?? "";
			if (!file.ok || type.includes("text/html")) return `${path} todavía no está publicado`;
		}
		return null;
	} catch (error) {
		return `sin respuesta: ${String(error)}`;
	}
}

/**
 * Espera a que la versión recién desplegada llegue completa antes del humo. Sin esto, las
 * pruebas corrían a los pocos segundos y fallaban con la app a medio publicar. Si no llega
 * dentro del límite, el humo falla: ahí sí hay un problema real.
 */
export default async function waitForDeploy() {
	const base = process.env.PREVIEW_URL ?? "";
	const expected =
		process.env.CI && existsSync(BUILT_INDEX) ? assetsOf(readFileSync(BUILT_INDEX, "utf8")) : null;
	const start = Date.now();
	let clean = 0;
	let last = "";
	while (Date.now() - start < LIMIT_MS) {
		const missing = await pending(base, expected);
		clean = missing ? 0 : clean + 1;
		if (missing && missing !== last) console.log(`Esperando la versión: ${missing}`);
		last = missing ?? last;
		if (clean === ROUNDS) {
			console.log(`Versión completa a los ${Math.round((Date.now() - start) / 1000)} s.`);
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
	}
	throw new Error(`La versión no quedó completa en ${LIMIT_MS / 1000} s. Lo último: ${last}`);
}
