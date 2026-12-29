import { expect, test } from "@playwright/test";
import { expectAccessible, getJson, login, pickPending, USERS } from "./helpers.ts";

interface Calendar {
	today: string;
	visits: { date: string }[];
	units: { name: string; total: number; done: number }[];
}

/** Píxeles entre la marca de cada selector y su opción elegida; el mayor de la pantalla. */
const markOffset = () =>
	Math.max(
		...[...document.querySelectorAll("label[data-on]")].map((label) => {
			const mark = label.parentElement?.querySelector(":scope > span[aria-hidden]");
			if (!mark) return Number.POSITIVE_INFINITY;
			const [a, b] = [label.getBoundingClientRect(), mark.getBoundingClientRect()];
			return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width));
		}),
	);

/** ADR 0049: el calendario cuenta lo realizado y no le pone fecha a las áreas del ciclo. */
test("programación: el calendario abre un día y crea una orden puntual con esa fecha", async ({
	page,
}) => {
	await login(page, USERS.coordinator);
	const [site] = await getJson<{ id: string }[]>(page, "/catalog/sites");
	const data = await getJson<Calendar>(page, `/cycles/calendar?siteId=${site?.id}`);
	const doneToday = data.visits.filter((v) => v.date === data.today).length;
	await page.goto("/programacion");
	const today = page.locator('button[aria-current="date"]');
	await expect(today).toHaveAccessibleName(new RegExp(`hoy.*\\b${doneToday} realizada`));
	await today.click();
	const dialog = page.getByRole("dialog");
	if (doneToday > 0)
		await expect(dialog.getByRole("heading", { name: `Realizadas (${doneToday})` })).toBeVisible();
	await expectAccessible(page);
	await dialog.getByRole("button", { name: "Orden puntual para este día" }).click();
	await expect(dialog.getByRole("heading", { name: "Orden puntual" })).toBeVisible();
	await expect(dialog.getByLabel("Fecha")).toHaveValue(data.today);
	await expect(dialog.getByLabel("Sede")).toHaveValue(site?.id ?? "");
});

test("seguimiento: el calendario cuenta lo marcado y un servicio lleva a sus pendientes", async ({
	page,
}) => {
	await login(page, USERS.biomedical);
	const order = await pickPending(page, "equipment");
	await page.goto("/seguimiento");
	// Se toca la etiqueta, como en el teléfono: el radio nativo mide 1 px y una barra fija lo puede tapar.
	const view = async (name: string) => {
		await page.locator("label").getByText(name, { exact: true }).click();
		await expect(page.getByRole("radio", { name })).toBeChecked();
	};
	await view("Calendario");
	const today = page.locator('button[aria-current="date"]');
	const count = async () =>
		Number(/(\d+) realizadas?/.exec((await today.getAttribute("aria-label")) ?? "")?.[1] ?? 0);
	const before = await count();
	expect((await page.request.post(`/api/v1/work-orders/${order.id}/done`, { data: {} })).ok()).toBe(
		true,
	);
	await page.reload();
	await view("Calendario");
	await expect.poll(count).toBe(before + 1);
	const phone = page.viewportSize();
	for (const width of [390, 820, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		// Al cambiar el ancho, la marca del selector se reubica en los cuadros siguientes: se mide
		// el contraste cuando ya quedó detrás de la opción elegida.
		await expect.poll(() => page.evaluate(markOffset), `marca a ${width} px`).toBeLessThan(2);
		await expectAccessible(page);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
			`${width} px`,
		).toBeLessThanOrEqual(0);
	}
	if (phone) await page.setViewportSize(phone);

	const { units } = await getJson<Calendar>(page, `/cycles/calendar?siteId=${order.siteId}`);
	const unit = units.find((u) => u.done < u.total);
	if (!unit) throw new Error("La semilla no tiene servicios con pendientes.");
	await page
		.getByRole("region", { name: "Avance por servicio" })
		.getByRole("button", { name: unit.name })
		.first()
		.click();
	await expect(page.getByLabel("Servicio")).toHaveValue(/.+/);
	await expect(page.getByRole("heading", { name: /^Áreas del ciclo/ })).toBeVisible();
	expect(
		(await page.request.post(`/api/v1/work-orders/${order.id}/pending`, { data: {} })).ok(),
	).toBe(true);
});
