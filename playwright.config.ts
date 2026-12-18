import { defineConfig, devices } from "@playwright/test";

/**
 * E2E (§13): flujos 1 a 7 y el detalle del tablero contra `cf dev` con la D1 local recién sembrada.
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
	projects: [{ name: "movil", use: { ...devices["Pixel 7"], browserName: "chromium" } }],
});
