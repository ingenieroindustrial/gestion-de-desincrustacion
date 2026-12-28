import { expect, test } from "@playwright/test";
import { expectAccessible, getJson, login, USERS } from "./helpers.ts";

interface Area {
	id: string;
	code: string;
	included: boolean;
}

/** ADR 0046: «Solo a mano» deja un área por fuera de los próximos ciclos. */
test("inventario: «Solo a mano» se guarda y separa el área", async ({ page }) => {
	await login(page, USERS.coordinator);
	const [site] = await getJson<{ id: string }[]>(page, "/catalog/sites");
	const context = () =>
		getJson<{ areas: Area[] }>(page, `/cycles/context?siteId=${site?.id}`).then((c) => c.areas);
	const [area] = await context();
	if (!area) throw new Error("La semilla no tiene áreas.");
	await page.goto("/programacion/inventario");
	await page.getByLabel("Buscar").fill(area.code);
	await page.getByRole("checkbox", { name: `Seleccionar ${area.code}`, exact: true }).check();
	await page.getByRole("button", { name: "Cambiar parámetros" }).click();
	const dialog = page.getByRole("dialog");
	await dialog.getByText("Solo a mano").click();
	await expectAccessible(page);
	await dialog.getByRole("button", { name: "Guardar parámetros" }).click();
	await expect(page.getByText("Parámetros guardados en 1 área")).toBeVisible();
	expect((await context()).find((a) => a.id === area.id)?.included).toBe(false);
	await page.getByRole("radio", { name: /^Solo a mano/ }).check({ force: true });
	await expect(page.getByRole("button", { name: `Editar ${area.code}` })).toBeVisible();

	const reset = await page.request.put("/api/v1/cycles/rules", {
		data: { siteId: site?.id, assetIds: [area.id], rule: { included: true } },
	});
	expect(reset.ok()).toBe(true);
});

/** Un área nueva no entra sola al ciclo abierto: se agrega, se quita y sale del inventario. */
test("inventario: un área nueva se agrega al ciclo y se puede quitar", async ({ page }) => {
	await login(page, USERS.coordinator);
	const code = `INV-${Date.now().toString(36).toUpperCase()}`;
	await page.goto("/programacion");
	await page.getByRole("link", { name: "Inventario de áreas" }).click();
	await expect(page.getByRole("heading", { level: 1, name: "Inventario de áreas" })).toBeVisible();
	await page.getByRole("button", { name: "Agregar área" }).click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Código").fill(code);
	await dialog.getByLabel("Nombre", { exact: true }).fill("Área de prueba");
	await dialog.getByLabel("Servicio").selectOption({ index: 1 });
	await dialog.getByLabel("Tipo de área").selectOption({ index: 1 });
	await expectAccessible(page);
	await dialog.getByRole("button", { name: "Crear" }).click();
	await expect(page.getByText(`Se guardó ${code}`)).toBeVisible();

	const button = (action: string) =>
		page.getByRole("button", { name: `${action} ${code}`, exact: true });
	await page.goto("/programacion");
	const view = (name: RegExp) => page.getByRole("radio", { name }).check({ force: true });
	await view(/^Lista de áreas/);
	await view(/^Fuera del ciclo/);
	await button("Agregar").click();
	await expect(page.getByText("1 área entró al ciclo")).toBeVisible();
	await view(/^Pendientes/);
	await button("Quitar").click();
	await dialog.getByLabel("Motivo").fill("En remodelación");
	await expectAccessible(page);
	await dialog.getByRole("button", { name: "Quitar del ciclo" }).click();
	await expect(page.getByText(`${code} salió del ciclo`)).toBeVisible();

	await page.goto(`/programacion/inventario?buscar=${code}`);
	await page.getByRole("button", { name: `Editar ${code}` }).click();
	await dialog.getByRole("button", { name: `Quitar ${code}` }).click();
	await expect(page.getByText(`${code} salió del inventario`)).toBeVisible();
	await page.goto("/programacion");
	await view(/^Lista de áreas/);
	await view(/^Fuera del ciclo/);
	await expect(button("Agregar")).toHaveCount(0);
});
