import { defineConfig, devices } from "@playwright/test";

/**
 * E2E (§13): flujos 2, 3, 4 y 6 contra `cf dev` con la D1 local recién sembrada.
 * Sin trazas, videos ni reportes subidos: el repositorio es público y las sesiones
 * usan las credenciales de demostración generadas en la propia corrida.
 */
const PORT = 8790;

export default defineConfig({
	testDir: "tests/e2e",
	fullyParallel: false,
	workers: 1,
	retries: process.env.CI ? 1 : 0,
	timeout: 90_000,
	expect: { timeout: 15_000 },
	reporter: process.env.CI ? [["list"], ["github"]] : "list",
	use: {
		baseURL: `http://localhost:${PORT}`,
		locale: "es-CO",
		timezoneId: "America/Bogota",
		trace: "off",
		video: "off",
		screenshot: "off",
	},
	projects: [{ name: "movil", use: { ...devices["Pixel 7"], browserName: "chromium" } }],
	webServer: {
		command: `npm run db:seed:generate && npm run db:reset && npx cf dev --port ${PORT}`,
		url: `http://localhost:${PORT}/api/v1/health`,
		timeout: 240_000,
		reuseExistingServer: !process.env.CI,
		stdout: "ignore",
		stderr: "pipe",
		// Browser Run local lanza Chrome con --no-sandbox solo si CI está definido.
		env: { CI: "1" },
	},
});
