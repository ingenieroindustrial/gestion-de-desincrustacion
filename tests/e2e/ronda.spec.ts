import { expect, type Page, test } from "@playwright/test";
import {
	expectAccessible,
	getJson,
	login,
	orders,
	pickPending,
	statusOf,
	USERS,
} from "./helpers.ts";

/**
 * Flujo completo del rediseño (ADR 0027 a 0029): programar el mes, marcar en Seguimiento
 * Biomédica, llenar la ronda con luminometría, firmar los tres y ver el informe.
 */

test("programación: propone el mes, lo confirma y las órdenes quedan en Seguimiento", async ({
	page,
}) => {
	await login(page, USERS.coordinator);
	await page.goto("/programacion");
	// «Ambos» viene elegido y suma lo de las otras dos vistas.
	const views = page.getByRole("group", { name: "Ver", exact: true });
	await expect(views.getByRole("radio", { name: /^Ambos/ })).toBeChecked();
	const [both, rooms, equipment] = (await views.locator("label").allInnerTexts()).map((t) =>
		Number(t.replace(/\D/g, "")),
	);
	expect(both).toBeGreaterThan(0);
	expect(both).toBe((rooms ?? 0) + (equipment ?? 0));
	await page
		.getByRole("button", { name: /^(Generar programación|Programar lo que falta)$/ })
		.click();
	await expectAccessible(page);
	const [response] = await Promise.all([
		page.waitForResponse((r) => r.url().endsWith("/monthly/confirm")),
		page.getByRole("button", { name: "Confirmar programación" }).click(),
	]);
	expect(response.status()).toBe(201);
	const { batchId, orders: count } = (await response.json()) as { batchId: string; orders: number };
	expect(count).toBeGreaterThan(0);

	await page.getByRole("link", { name: "Ver en Seguimiento" }).click();
	await expect(
		page.getByRole("heading", { level: 1, name: "Seguimiento Biomédica" }),
	).toBeVisible();
	await expect(page.getByText("GRUPO ELITE").first()).toBeVisible();

	// Deshacer cancela lo pendiente sin borrar nada (ADR 0020).
	const undo = await page.request.post(`/api/v1/schedule-batches/${batchId}/undo`, { data: {} });
	expect(((await undo.json()) as { cancelled: number }).cancelled).toBe(count);
});

test("programación: se agrega y se quita una habitación o un equipo del mes", async ({ page }) => {
	await login(page, USERS.coordinator);
	await page.goto("/programacion");
	const add = page.getByRole("button", { name: /^Agregar / }).first();
	const code = ((await add.textContent()) ?? "").replace("Agregar", "").trim();
	const button = (action: string) =>
		page.getByRole("button", { name: `${action} ${code}`, exact: true });

	// En la propuesta se quita al instante.
	await button("Agregar").click();
	await expect(page.getByText(/^Propuesta de 1 (habitación|equipo),/)).toBeVisible();
	await button("Quitar").click();
	await expect(page.getByText(/^Propuesta de/)).toBeHidden();

	// Ya confirmada es una orden: se quita con motivo y se puede volver a agregar.
	await button("Agregar").click();
	await page.getByRole("button", { name: "Confirmar programación" }).click();
	await expect(page.getByText("Quedó programada 1 orden")).toBeVisible();
	await button("Quitar").click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Motivo").fill("En remodelación");
	await expectAccessible(page);
	await dialog.getByRole("button", { name: "Quitar del mes" }).click();
	await expect(dialog).toBeHidden();
	await expect(button("Agregar")).toBeVisible();
});

test("seguimiento: marca realizada, deshace y separa habitaciones de equipos", async ({ page }) => {
	await login(page, USERS.biomedical);
	const equipment = await pickPending(page, "equipment");
	await page.goto("/seguimiento");
	await page.getByRole("group", { name: "Qué ver" }).getByText("Equipos").click();
	const row = page.getByRole("listitem").filter({ hasText: equipment.assetCode }).first();
	await row.getByText("Realizada", { exact: true }).click();
	await expect(page.getByText(`${equipment.assetCode} quedó realizada hoy`)).toBeVisible();
	await expect.poll(() => statusOf(page, equipment.id)).toBe("done");
	await page.getByRole("button", { name: "Deshacer" }).click();
	await expect.poll(() => statusOf(page, equipment.id)).toBe("scheduled");
});

test("seguimiento sin señal: lo marcado queda en cola y se envía al volver", async ({
	page,
	context,
}) => {
	await login(page, USERS.biomedical);
	const room = await pickPending(page, "room");
	await page.goto("/seguimiento");
	const row = page.getByRole("listitem").filter({ hasText: room.assetCode }).first();
	await expect(row).toBeVisible();
	await context.setOffline(true);
	await row.getByText("Realizada", { exact: true }).click();
	await expect(page.getByText("Se enviará al volver la señal.")).toBeVisible();
	await context.setOffline(false);
	await expect.poll(() => statusOf(page, room.id), { timeout: 30_000 }).toBe("done");
});

async function drawSignature(page: Page) {
	const pad = page.locator("dialog[open] canvas").first();
	await pad.scrollIntoViewIfNeeded();
	const box = await pad.boundingBox();
	if (!box) throw new Error("Sin recuadro de firma.");
	await page.mouse.move(box.x + 40, box.y + 60);
	await page.mouse.down();
	for (let i = 0; i < 8; i++)
		await page.mouse.move(box.x + 40 + i * 20, box.y + 60 + (i % 2 ? -20 : 20));
	await page.mouse.up();
}

test("informe: lo marcado como realizado entra solo y desde ahí se registra la luminometría", async ({
	page,
}) => {
	await login(page, USERS.biomedical);
	const equipment = await pickPending(page, "equipment");
	const done = await page.request.post(`/api/v1/work-orders/${equipment.id}/done`, { data: {} });
	expect(done.ok()).toBe(true);
	await page.goto("/ronda/informe?view=missing");
	await expectAccessible(page);
	const link = page.getByRole("link", { name: `Registrar luminometría de ${equipment.assetCode}` });
	await link.click();
	await expect(page.getByRole("region", { name: "Medición luminometría" })).toBeInViewport();
	await page.getByLabel("Valor medido").first().fill("40");
	await page
		.getByRole("group", { name: "Resultado", exact: true })
		.first()
		.getByText("Cumple", { exact: true })
		.click();
	await page.getByRole("button", { name: "Guardar cambios" }).click();
	await expect(page.getByText("Ronda guardada", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Volver al informe" }).click();
	await expect(page).toHaveURL(/view=missing/);
	await expect(link).toHaveCount(0);
});

test("ronda: se llena con luminometría, la firman los tres y sale el informe", async ({ page }) => {
	test.setTimeout(120_000);
	await login(page, USERS.biomedical);
	const room = await pickPending(page, "room");
	// Solo se puede agregar un equipo realizado el mismo día (ADR 0035).
	const [equipment] = await orders(
		page,
		`statuses=scheduled&round=none&assetClass=equipment&siteId=${room.siteId}`,
	);
	if (!equipment) throw new Error("No hay equipos pendientes en la sede.");
	await page.goto(`/ronda/${room.id}`);
	const picker = page.getByLabel("Equipo realizado el mismo día");
	const option = picker.getByRole("option", { name: new RegExp(`^${equipment.assetCode} `) });
	await expect(page.getByRole("region", { name: "Equipos revisados" })).toBeVisible();
	await expect(option).toHaveCount(0);
	await page.request.post(`/api/v1/work-orders/${equipment.id}/done`, { data: {} });
	await page.reload();
	await expect(option).toBeAttached();
	await picker.selectOption((await option.getAttribute("value")) ?? "");
	await page.getByRole("button", { name: "Agregar equipo" }).click();
	const added = page.getByLabel("Nombre del equipo").last();
	await expect(added).toHaveValue(equipment.assetName);
	await expect(added).not.toBeEditable();
	await expect(option).toHaveCount(0);
	await page.getByLabel("Hora de inicio").fill("00:01");
	for (const group of await page.getByRole("group", { name: /Estado (físico|funcional)/ }).all())
		await group.getByText("OK", { exact: true }).click();
	const values = page.getByLabel("Valor medido");
	await values.nth(0).fill("120");
	await values.nth(1).fill("480");
	const results = page.getByRole("group", { name: "Resultado", exact: true });
	await results.nth(0).getByText("Cumple", { exact: true }).click();
	await results.nth(1).getByText("No cumple", { exact: true }).click();
	// Lo que no cumple se limpia de nuevo y se mide otra vez.
	await page.getByLabel("Nuevo valor").fill("90");
	await page
		.getByRole("group", { name: "Resultado de la segunda" })
		.getByText("Cumple", { exact: true })
		.click();
	await page
		.getByRole("group", { name: /batería/ })
		.getByText("Sí", { exact: true })
		.click();
	await page.getByLabel("Hora final").fill("00:02");
	await expectAccessible(page);
	await page
		.getByRole("button", { name: /Guardar/ })
		.first()
		.click();

	for (const role of ["entregado por", "recibido por", "revisado por"]) {
		await page.getByRole("button", { name: `Firmar: ${role}` }).click();
		const dialog = page.getByRole("dialog");
		await dialog.getByLabel("Nombre completo").fill("Persona de Ejemplo");
		await drawSignature(page);
		await dialog.getByRole("checkbox").check();
		if (role === "revisado por") await expectAccessible(page);
		await dialog.getByRole("button", { name: "Firmar" }).click();
		await expect(dialog).toBeHidden();
	}
	await expect.poll(() => statusOf(page, room.id)).toBe("closed");
	const [signed] = await orders(page, `q=${room.code}`);
	expect(signed).toMatchObject({ round: "signed", signatures: 3 });
	await page.getByRole("link", { name: "Ver hoja del día" }).first().click();
	await expect(
		page
			.getByRole("region", { name: /^Hoja de / })
			.getByRole("img", { name: /Persona de Ejemplo/ }),
	).toHaveCount(3);
	await expectAccessible(page);
});

test("informe por habitación: la habitación y sus equipos del día van en una hoja y se firman una vez", async ({
	page,
}) => {
	await login(page, USERS.biomedical);
	// Una sede con dos equipos y una habitación pendientes; no toda sede los tiene en la semilla.
	const pending = "statuses=scheduled&round=none&sort=date";
	const equipment = await orders(page, `${pending}&assetClass=equipment`);
	const inside = equipment.find((e) => equipment.filter((o) => o.siteId === e.siteId).length > 1);
	const other = equipment.find((e) => e.siteId === inside?.siteId && e.id !== inside.id);
	if (!inside || !other) throw new Error("Faltan equipos pendientes en una misma sede.");
	const [room] = await orders(page, `${pending}&assetClass=room&siteId=${inside.siteId}`);
	if (!room) throw new Error("Falta una habitación pendiente en la sede.");
	// Uno de los equipos está en la habitación; el otro se realiza el mismo día en otra parte.
	const moved = await page.request.patch(`/api/v1/catalog/assets/${inside.assetId}`, {
		data: { roomId: room.assetId },
	});
	expect(moved.ok()).toBe(true);
	const pair = [room, inside];
	// Un día sin más visitas, para que el informe tenga solo estas.
	let day = "";
	for (let i = 1; i <= 28 && !day; i++) {
		const candidate = `2026-01-${String(i).padStart(2, "0")}`;
		const report = await getJson<{ items: unknown[] }>(
			page,
			`/rounds/report?from=${candidate}&to=${candidate}`,
		);
		if (report.items.length === 0) day = candidate;
	}
	for (const o of [...pair, other]) {
		await page.request.post(`/api/v1/work-orders/${o.id}/done`, { data: { doneOn: day } });
		const saved = await page.request.post(`/api/v1/rounds/${o.id}`, {
			data: {
				roundDate: day,
				startTime: "08:00",
				endTime: "09:00",
				specificLocation: o.assetCode,
				equipment: [{ name: "Monitor", physicalState: "ok", functionalState: "ok" }],
				readings: [{ surface: "Pantalla", rlu: 40, meets: true }],
				batteryConnected: true,
				capturedAt: new Date().toISOString(),
			},
		});
		expect(saved.ok()).toBe(true);
	}
	await page.goto(`/ronda/informe?from=${day}&to=${day}`);
	await expect(page.getByText("3 visitas realizadas en 2 hojas")).toBeVisible();
	await page.getByRole("link", { name: `Ver hoja y firmar de ${room.assetCode}` }).click();
	const sheet = page.getByRole("region", { name: /^Hoja de / });
	await expect(sheet).toHaveCount(1);
	for (const o of pair) await expect(sheet.getByText(o.assetCode).first()).toBeAttached();
	await expectAccessible(page);

	for (const role of ["entregado por", "recibido por"]) {
		await page.getByRole("button", { name: `Firmar la hoja: ${role}` }).click();
		const dialog = page.getByRole("dialog");
		await dialog.getByLabel("Nombre completo").fill("Persona de Ejemplo");
		await drawSignature(page);
		await dialog.getByRole("checkbox").check();
		await dialog.getByRole("button", { name: "Firmar" }).click();
		await expect(dialog).toBeHidden();
	}
	for (const o of pair) await expect.poll(() => statusOf(page, o.id)).toBe("closed");
	expect(await statusOf(page, other.id)).toBe("done");
	await expect(sheet.getByRole("img", { name: /Persona de Ejemplo/ })).toHaveCount(2);
});

test("ronda desde la lista: se llena ahí mismo y se firma una vez por habitación", async ({
	page,
}) => {
	await login(page, USERS.biomedical);
	const room = await pickPending(page, "room");
	await page.goto("/ronda");
	await page.getByLabel("Buscar habitación o equipo").fill(room.assetCode);
	const row = page.getByRole("listitem").filter({ hasText: room.assetCode }).first();
	await row.getByRole("button", { name: `Llenar aquí ${room.assetCode}` }).click();
	const form = page.getByRole("form", { name: `Llenar la ronda de ${room.assetCode}` });
	await expect(form.getByRole("region", { name: "Medición luminometría" })).toBeVisible();
	for (const group of await form.getByRole("group", { name: /Estado (físico|funcional)/ }).all())
		await group.getByText("OK", { exact: true }).click();
	if ((await form.getByLabel("Valor medido").count()) === 0) {
		await form.getByRole("button", { name: "Agregar superficie" }).click();
		await form.getByLabel("Superficie", { exact: true }).fill("Baranda");
	}
	await form.getByLabel("Valor medido").first().fill("40");
	await form
		.getByRole("group", { name: "Resultado", exact: true })
		.first()
		.getByText("Cumple", { exact: true })
		.click();
	await form
		.getByRole("group", { name: /batería/ })
		.getByText("Sí", { exact: true })
		.click();
	await expectAccessible(page);
	await form.getByRole("button", { name: "Guardar como realizada" }).click();
	await expect(page.getByText(`${room.assetCode}: ronda guardada`)).toBeVisible();
	await expect.poll(() => statusOf(page, room.id)).toBe("done");

	// La misma ronda queda por firmar, y se firma desde un informe por habitación.
	await page.getByRole("button", { name: "Ver las que faltan por firmar" }).click();
	await page.getByRole("link", { name: "Firmar por habitación" }).click();
	const signatures = page.getByRole("region", {
		name: new RegExp(`^Firmas de ${room.assetCode} `),
	});
	await expectAccessible(page);
	for (const role of ["entregado por", "recibido por"]) {
		await signatures.getByRole("button", { name: `Firmar la hoja: ${role}` }).click();
		const dialog = page.getByRole("dialog");
		await dialog.getByLabel("Nombre completo").fill("Persona de Ejemplo");
		await drawSignature(page);
		await dialog.getByRole("checkbox").check();
		await dialog.getByRole("button", { name: "Firmar" }).click();
		await expect(dialog).toBeHidden();
	}
	await expect.poll(() => statusOf(page, room.id)).toBe("closed");
});

test("filtro de sede: está en todas las pestañas y separa las visitas", async ({ page }) => {
	await login(page, USERS.admin);
	for (const path of [
		"/dashboard",
		"/programacion",
		"/programacion/inventario",
		"/programacion/lotes",
		"/programacion/exportar",
		"/seguimiento",
		"/ronda/informe",
		"/informes",
		"/catalogo/estructura",
		"/catalogo/activos",
	]) {
		await page.goto(path);
		await expect(page.getByRole("combobox", { name: "Sede", exact: true }), path).toBeVisible();
	}
	await page.goto("/ordenes");
	await page.getByRole("button", { name: /^Filtros/ }).click();
	await expect(page.getByLabel("Sede", { exact: true })).toBeVisible();

	await page.goto("/ronda");
	const site = page.getByLabel("Sede", { exact: true });
	const total = async (label: string) => {
		const answer = page.waitForResponse(
			(r) => r.url().includes("/work-orders?") && r.url().includes("siteId="),
		);
		await site.selectOption({ label });
		return ((await (await answer).json()) as { total: number }).total;
	};
	const all = await page.request.get("/api/v1/work-orders?round=none&statuses=scheduled,done");
	const everything = ((await all.json()) as { total: number }).total;
	const kennedy = await total("Sede Kennedy");
	const santaAna = await total("Sede Santa Ana");
	expect(kennedy).toBeGreaterThan(0);
	expect(kennedy + santaAna).toBe(everything);
});
