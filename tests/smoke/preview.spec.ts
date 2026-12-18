import { expect, test } from "@playwright/test";

/**
 * Humo contra la preview desplegada del PR (Fase 5). Solo lecturas y sin credenciales:
 * la preview comparte la D1 de datos ficticios y el plan gratuito limita las escrituras
 * (ADR 0014). Los flujos completos corren en el job E2E contra `cf dev` con D1 fresca.
 */

test("la API responde y exige sesión", async ({ request }) => {
	const health = await request.get("/api/v1/health");
	expect(health.ok()).toBe(true);
	expect(health.headers()["cache-control"]).toContain("no-store");

	const shift = await request.get("/api/v1/field/shift");
	expect(shift.status()).toBe(401);
	expect(shift.headers()["content-type"]).toContain("application/problem+json");
});

test("la aplicación sirve el ingreso con sus encabezados de seguridad", async ({ page }) => {
	const errors: string[] = [];
	page.on("console", (m) => {
		// /auth/me responde 401 sin sesión: es lo esperado en el ingreso.
		if (m.type() === "error" && !/status of 401/.test(m.text())) errors.push(m.text());
	});
	page.on("pageerror", (e) => errors.push(e.message));

	const response = await page.goto("/ingresar");
	expect(response?.ok()).toBe(true);
	const headers = response?.headers() ?? {};
	expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
	expect(headers["x-content-type-options"]).toBe("nosniff");
	expect(headers["strict-transport-security"]).toContain("max-age=");

	await expect(page.getByRole("heading", { name: "Gestión de Desincrustación" })).toBeVisible();
	await expect(page.getByLabel("Usuario")).toBeVisible();
	await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
	expect(errors).toEqual([]);
});

test("una ruta privada sin sesión lleva al ingreso", async ({ page }) => {
	await page.goto("/tablero");
	await expect(page).toHaveURL(/\/ingresar/);
});

test("la verificación pública no revela nada con un código inventado", async ({ page }) => {
	await page.goto("/verificar/ZZZZ-ZZZZ-ZZZZ");
	await expect(page.getByText("No encontramos esa acta")).toBeVisible();
});

test("el manifiesto y el service worker de la PWA están publicados", async ({ request }) => {
	const manifest = await request.get("/manifest.webmanifest");
	expect(manifest.ok()).toBe(true);
	const sw = await request.get("/sw.js");
	expect(sw.ok()).toBe(true);
	expect(sw.headers()["cache-control"]).toContain("no-cache");
});

/**
 * Presupuesto de §10: LCP menor de 2 s en un Android de gama media con 4G. Se emula con
 * CDP: CPU 4 veces más lenta y red 4G (9 Mbps de bajada, 1,5 de subida, 150 ms de latencia),
 * con la caché vacía, que es la primera visita del turno.
 */
test("el ingreso pinta su contenido principal en menos de 2 s con 4G y CPU de gama media", async ({
	page,
	browserName,
}) => {
	test.skip(browserName !== "chromium", "La emulación de red y CPU usa CDP.");
	const cdp = await page.context().newCDPSession(page);
	await cdp.send("Network.enable");
	await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
	await cdp.send("Network.emulateNetworkConditions", {
		offline: false,
		latency: 150,
		downloadThroughput: (9 * 1024 * 1024) / 8,
		uploadThroughput: (1.5 * 1024 * 1024) / 8,
	});
	await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

	await page.goto("/ingresar", { waitUntil: "load" });
	await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
	const lcp = await page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				new PerformanceObserver((list) => {
					const entries = list.getEntries();
					resolve(entries[entries.length - 1]?.startTime ?? 0);
				}).observe({ type: "largest-contentful-paint", buffered: true });
			}),
	);
	console.log(`LCP de /ingresar: ${Math.round(lcp)} ms`);
	expect(lcp).toBeGreaterThan(0);
	expect(lcp).toBeLessThan(2000);
});

test("el service worker queda activo para abrir la app sin señal (§4.3)", async ({ page }) => {
	await page.goto("/ingresar");
	// Instalar copia la app en caché; se espera a que termine de activarse.
	await expect
		.poll(
			() =>
				page.evaluate(async () => {
					const reg = await navigator.serviceWorker.getRegistration();
					return reg?.active?.state ?? "sin registrar";
				}),
			{ timeout: 20_000 },
		)
		.toBe("activated");
});
