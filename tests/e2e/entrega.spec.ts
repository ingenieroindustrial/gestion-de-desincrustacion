import { expect, type Page, test } from "@playwright/test";
import { expectAccessible, getJson, login, pinOf, USERS } from "./helpers.ts";

async function sign(page: Page) {
	const pad = page.getByRole("img", { name: /Firma del receptor/ });
	await pad.evaluate((el) => el.scrollIntoView({ block: "center" }));
	const box = await pad.boundingBox();
	if (!box) throw new Error("No se ve el área de firma.");
	await page.mouse.move(box.x + 30, box.y + box.height / 2);
	await page.mouse.down();
	for (let i = 0; i <= 30; i++)
		await page.mouse.move(box.x + 30 + i * 8, box.y + box.height / 2 - Math.sin(i / 4) * 40);
	await page.mouse.up();
	await expect(page.getByRole("img", { name: /firma registrada/ })).toBeVisible();
}

test("flujo 6: firma con PIN, acta PDF y verificación pública por QR", async ({
	page,
	browser,
}) => {
	await login(page, USERS.biomedical);
	const { orders } = await getJson<{ orders: { id: string; assetName: string }[] }>(
		page,
		"/handover/pending",
	);
	const order = orders[0];
	if (!order) throw new Error("No hay entregas pendientes en la semilla.");

	await page.goto("/campo/entregas");
	await page
		.getByRole("link", { name: new RegExp(order.assetName) })
		.first()
		.click();
	const proceed = page.getByRole("button", { name: "Continuar con quien recibe" });
	await expect(proceed).toBeVisible();
	// axe mide el área visible: con la barra inferior fija, el botón se revisa ya desplazado a la vista.
	await proceed.evaluate((el) => el.scrollIntoView({ block: "center" }));
	await expectAccessible(page);
	await page.getByRole("button", { name: "Continuar con quien recibe" }).click();

	await page.locator("label", { hasText: "Paola Ruiz" }).first().click();
	// Un PIN errado no firma y avisa cuántos intentos quedan.
	const pin = pinOf(USERS.receiver);
	const wrong = pin === "135790" ? "135791" : "135790";
	await page.getByLabel("PIN del receptor").fill(wrong);
	await page.getByRole("button", { name: "Continuar a la firma" }).click();
	await page.getByRole("checkbox", { name: /acepta el texto anterior/ }).check();
	await sign(page);
	await page.getByRole("button", { name: /Firmar y cerrar la orden/ }).click();
	// Vuelve al paso del receptor con el aviso junto al PIN.
	await expect(page.getByRole("alert").filter({ hasText: /Le quedan \d intentos/ })).toBeVisible();
	await page.getByLabel("PIN del receptor").fill(pin);
	await page.getByRole("button", { name: "Continuar a la firma" }).click();
	await page.getByRole("checkbox", { name: /acepta el texto anterior/ }).check();
	await sign(page);
	await expectAccessible(page);
	await page.getByRole("button", { name: /Firmar y cerrar la orden/ }).click();
	await expect(page.getByText("Entrega firmada y orden cerrada")).toBeVisible();
	const code = (
		await page
			.locator("strong")
			.filter({ hasText: /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/ })
			.textContent()
	)?.trim();
	expect(code).toBeTruthy();

	// El PDF se genera con Browser Run; si aún no está, el pedido lo genera.
	await expect
		.poll(
			async () =>
				(await page.request.get(`/api/v1/handover/orders/${order.id}/certificate.pdf`)).status(),
			{ timeout: 60_000, intervals: [2_000, 4_000] },
		)
		.toBe(200);
	const pdf = await page.request.get(`/api/v1/handover/orders/${order.id}/certificate.pdf`);
	expect(pdf.headers()["content-type"]).toBe("application/pdf");
	expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

	// Verificación pública: sin sesión y sin datos personales.
	const visitor = await browser.newPage();
	await visitor.goto(`/verificar/${code}`);
	await expect(visitor.getByText("Acta auténtica")).toBeVisible();
	await expect(visitor.getByText(order.assetName, { exact: false }).first()).toBeVisible();
	await expect(visitor.getByText("Paola")).toHaveCount(0);
	await expectAccessible(visitor);
	await visitor.close();
});
