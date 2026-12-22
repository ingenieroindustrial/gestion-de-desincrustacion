import { expect, test } from "@playwright/test";
import { getJson, login, USERS } from "./helpers.ts";

interface Asset {
	id: string;
	code: string;
	class: "room" | "equipment";
	overdueSince: string | null;
}

/** ADR 0033: quien programa asocia una habitación y un equipo, y la propuesta los pone el mismo día. */
test("parámetros: lo que comparte grupo queda el mismo día y lo manual no entra", async ({
	page,
}) => {
	await login(page, USERS.coordinator);
	const [site] = await getJson<{ id: string }[]>(page, "/catalog/sites");
	const year = new Date().getUTCFullYear() + 1;
	const month = `${year}-08`;
	const path = `/monthly/context?siteId=${site?.id}&month=${month}`;
	const { assets } = await getJson<{ assets: Asset[] }>(page, path);
	const room = assets.find((a) => a.class === "room") as Asset;
	const [equipment, manual] = assets.filter((a) => a.class === "equipment") as [Asset, Asset];
	const reset = () =>
		page.request.put("/api/v1/monthly/rules", {
			data: {
				siteId: site?.id,
				assetIds: [room.id, equipment.id, manual.id],
				rule: { included: true, groupName: null },
			},
		});
	expect((await reset()).ok()).toBe(true);

	await page.goto("/programacion/parametros");
	const pick = async (code: string) => {
		await page.getByLabel("Buscar").fill(code);
		await page.getByRole("checkbox", { name: `Seleccionar ${code}`, exact: true }).check();
	};
	const dialog = page.getByRole("dialog");
	const save = async () => {
		await dialog.getByRole("button", { name: "Guardar parámetros" }).click();
		await expect(page.getByText(/^Parámetros guardados en/)).toBeVisible();
	};
	await pick(room.code);
	await pick(equipment.code);
	await page.getByRole("button", { name: "Cambiar parámetros" }).click();
	await dialog.getByLabel(/Programar junto con/).fill("Prueba conjunta");
	await save();
	await pick(manual.code);
	await page.getByRole("button", { name: "Cambiar parámetros" }).click();
	await dialog.getByText("Solo a mano").click();
	await save();

	await page.goto("/programacion");
	const generate = page.getByRole("button", {
		name: /Generar programación|Programar lo que falta/,
	});
	// Un mes lejano y sin órdenes: la prueba no depende de lo ya programado.
	const title = page.getByRole("heading", { level: 2, name: new RegExp(`agosto de ${year}`, "i") });
	while (!(await title.isVisible())) {
		await page.getByRole("button", { name: "Mes siguiente" }).click();
		await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
	}
	await generate.click();
	await expect(page.getByText(/^Propuesta de/)).toBeVisible();
	const proposal = await page.evaluate((m) => {
		const key = Object.keys(sessionStorage).find((k) => k.endsWith(m));
		return JSON.parse(sessionStorage.getItem(key ?? "") ?? "[]") as {
			assetId: string;
			date: string;
		}[];
	}, month);
	const dateOf = (a: Asset) => proposal.find((i) => i.assetId === a.id)?.date;
	expect(dateOf(room)).toBeTruthy();
	expect(dateOf(equipment)).toBe(dateOf(room));
	expect(dateOf(manual)).toBeUndefined();
	expect((await reset()).ok()).toBe(true);
});
