import { expect, test } from "@playwright/test";
import { expectAccessible, getJson, login, USERS } from "./helpers.ts";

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

	const open = (kind: "habitaciones" | "equipos") =>
		page.goto(`/programacion/inventario?ver=${kind}`);
	const pick = async (code: string) => {
		await page.getByLabel("Buscar").fill(code);
		await page.getByRole("checkbox", { name: `Seleccionar ${code}`, exact: true }).check();
	};
	const dialog = page.getByRole("dialog");
	const save = async () => {
		await dialog.getByRole("button", { name: "Guardar parámetros" }).click();
		await expect(page.getByText(/^Parámetros guardados en/)).toBeVisible();
	};
	// El mismo nombre de grupo une una habitación y un equipo de los dos inventarios.
	for (const [kind, code] of [
		["habitaciones", room.code],
		["equipos", equipment.code],
	] as const) {
		await open(kind);
		await pick(code);
		await page.getByRole("button", { name: "Cambiar parámetros" }).click();
		await dialog.getByLabel(/Programar junto con/).fill("Prueba conjunta");
		await save();
	}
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

/** ADR 0036: quien programa agrega y quita equipos de su inventario, y la programación lo sigue. */
test("inventario: un equipo nuevo entra a la programación y al quitarlo deja de salir", async ({
	page,
}) => {
	await login(page, USERS.coordinator);
	const code = `INV-${Date.now().toString(36).toUpperCase()}`;
	await page.goto("/programacion");
	await page.getByRole("link", { name: "Inventario de equipos" }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: "Inventario de equipos" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Agregar equipo" }).click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Código").fill(code);
	await dialog.getByLabel("Nombre", { exact: true }).fill("Equipo de prueba");
	await dialog.getByLabel("Servicio").selectOption({ index: 1 });
	await dialog.getByLabel("Tipo de activo").selectOption({ index: 1 });
	await expectAccessible(page);
	await dialog.getByRole("button", { name: "Crear" }).click();
	await expect(page.getByText(`Se guardó ${code}.`)).toBeVisible();

	const inMonth = page.getByRole("button", { name: `Agregar ${code}`, exact: true });
	await page.goto("/programacion");
	await expect(inMonth).toBeVisible();

	await page.goto(`/programacion/inventario?ver=equipos&buscar=${code}`);
	await page.getByRole("button", { name: `Editar ${code}` }).click();
	await dialog.getByRole("button", { name: `Quitar ${code}` }).click();
	await expect(page.getByText(`${code} salió del inventario.`)).toBeVisible();
	await page.goto("/programacion");
	await expect(page.getByRole("button", { name: /^Agregar / }).first()).toBeVisible();
	await expect(inMonth).toHaveCount(0);
});

/** ADR 0042: solo se programa lo filtrado y la pantalla avisa lo que queda por fuera. */
test("programación: con Equipos filtrado solo propone equipos y avisa las habitaciones", async ({
	page,
}) => {
	await login(page, USERS.coordinator);
	const [site] = await getJson<{ id: string }[]>(page, "/catalog/sites");
	const year = new Date().getUTCFullYear() + 1;
	const month = `${year}-09`;
	const { assets } = await getJson<{ assets: Asset[] }>(
		page,
		`/monthly/context?siteId=${site?.id}&month=${month}`,
	);
	await page.goto("/programacion");
	const title = page.getByRole("heading", {
		level: 2,
		name: new RegExp(`septiembre de ${year}`, "i"),
	});
	while (!(await title.isVisible())) {
		await page.getByRole("button", { name: "Mes siguiente" }).click();
		await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
	}
	await page.getByRole("radio", { name: /^Equipos/ }).check({ force: true });
	await page.getByRole("button", { name: /Generar programación|Programar lo que falta/ }).click();
	await expect(page.getByText(/^Propuesta de \d+ equipos?, aún sin guardar/)).toBeVisible();
	const proposal = await page.evaluate((m) => {
		const key = Object.keys(sessionStorage).find((k) => k.endsWith(m));
		return JSON.parse(sessionStorage.getItem(key ?? "") ?? "[]") as { assetId: string }[];
	}, month);
	const classOf = new Map(assets.map((a) => [a.id, a.class]));
	expect(proposal.length).toBeGreaterThan(0);
	expect(proposal.every((i) => classOf.get(i.assetId) === "equipment")).toBe(true);
	await expect(page.getByText(/^Faltan? [\d.]+ habitaci(ón|ones) por programar/)).toBeVisible();
	await expectAccessible(page);
	await page.getByRole("button", { name: "Ver lo que falta" }).click();
	await expect(page.getByRole("radio", { name: /^Habitaciones/ })).toBeChecked();
});
