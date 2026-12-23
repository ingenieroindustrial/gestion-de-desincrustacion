import { defineConfig, devices } from "@playwright/test";

/**
 * E2E (§13): programación por ciclos, seguimiento, ronda con firmas, tablero, ingreso, permisos y
 * barrido de pantallas contra `cf dev` con la D1 local recién sembrada.
 * Sin trazas, videos ni reportes subidos: el repositorio es público y las sesiones
 * usan las credenciales de demostración generadas en la propia corrida.
 */
// El servidor lo levanta scripts/e2e.mjs (npm run e2e); también sirve un `cf dev` ya abierto.
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:8790";

export default defineConfig({
	testDir: "tests/e2e",
	fullyParallel: false,
	workers: 1,
	retries: process.env.CI ? 1 : 0,
	timeout: 90_000,
	expect: { timeout: 15_000 },
	reporter: process.env.CI ? [["list"], ["github"]] : "list",
	use: {
		baseURL: BASE_URL,
		locale: "es-CO",
		timezoneId: "America/Bogota",
		trace: "off",
		video: "off",
		screenshot: "off",
	},
	projects: [
		{ name: "movil", use: { ...devices["Pixel 7"], browserName: "chromium" } },
		// Safari de iPhone (WebKit). La CI lo corre en su propio job, con D1 fresca;
		// en local solo se activa con E2E_WEBKIT=1 porque exige instalar WebKit.
		...(process.env.E2E_WEBKIT ? [{ name: "iphone", use: { ...devices["iPhone 14"] } }] : []),
	],
});
