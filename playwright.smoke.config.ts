import { defineConfig, devices } from "@playwright/test";

/** Humo contra la preview del PR: `PREVIEW_URL=https://… npx playwright test -c playwright.smoke.config.ts`. */
const BASE_URL = process.env.PREVIEW_URL;
if (!BASE_URL) throw new Error("Falta PREVIEW_URL con la dirección de la preview.");

export default defineConfig({
	testDir: "tests/smoke",
	globalSetup: "./tests/smoke/wait-for-deploy.ts",
	workers: 1,
	retries: 2,
	timeout: 30_000,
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
